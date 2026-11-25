const axios = require("axios");
const db = require("../config/db");
const { randomUUID } = require("node:crypto");
const { recommendations } = require("../utils/forecastAdvice");

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://localhost:8000";

async function saveForecast(product_id, forecastData, policy) {
  const connection = await db.connect();
  const runId = randomUUID();
  try {
    await connection.query("BEGIN");
    await connection.query("SELECT id FROM products WHERE id=$1 FOR UPDATE", [
      product_id,
    ]);
    for (const day of forecastData.predictions) {
      await connection.query(
        `INSERT INTO forecast_results
              (product_id, forecast_date, predicted_demand, confidence_interval_lower, confidence_interval_upper, suggested_reorder,
               forecast_run_id, model_name, model_version, replenishment_policy)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          Number(product_id),
          day.date,
          day.predicted_demand,
          day.ci_lower ?? null,
          day.ci_upper ?? null,
          forecastData.suggested_reorder,
          runId,
          forecastData.selected_model || "legacy_xgboost",
          forecastData.model_version || "legacy-model.pkl",
          policy ? JSON.stringify(policy) : null,
        ],
      );
    }
    await connection.query("COMMIT");
    forecastData.forecast_run_id = runId;
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally {
    connection.release();
  }
}

exports.operationalPredict = async (req, res) => {
  try {
    const response = await axios.post(
      `${AI_SERVICE_URL}/operational/predict`,
      req.body,
      {
        timeout: 60000,
        headers: { Authorization: req.headers.authorization },
      },
    );
    const comparison = Array.isArray(response.data.comparisons);
    if (!comparison)
      await saveForecast(
        req.body.product_id,
        response.data,
        req.body.replenishment,
      );
    res.json({
      data: response.data,
      message: comparison
        ? "Model comparison generated"
        : "Operational forecast saved",
    });
  } catch (error) {
    res
      .status(error.response?.status || 503)
      .json({
        message: "Operational forecast failed",
        detail:
          error.response?.data?.detail ||
          "Unable to generate or save forecast. Check the services and workflow schema.",
      });
  }
};

exports.getRecommendations = async (req, res) => {
  try {
    res.json({ recommendations: await recommendations(db) });
  } catch {
    res.status(500).json({ message: "Unable to load recommendations" });
  }
};

// POST /api/forecast/train
exports.trainModel = async (req, res) => {
  try {
    const benchmark = req.body?.source === "benchmark";
    const response = await axios.post(
      `${AI_SERVICE_URL}/train`,
      benchmark ? req.body : null,
      {
        timeout: 120000,
        headers: { Authorization: req.headers.authorization },
      },
    );
    res
      .status(response.status || 200)
      .json({
        message: benchmark
          ? "Benchmark training queued"
          : "Model trained successfully",
        data: response.data,
      });
  } catch (err) {
    if (err.code === "ECONNREFUSED") {
      return res
        .status(503)
        .json({
          message:
            "AI Service is not running. Please start the Python service on port 8000.",
        });
    }
    const detail = err.response?.data?.detail || err.message;
    res
      .status(err.response?.status || 500)
      .json({ message: "Training failed", detail });
  }
};

// GET /api/forecast/metrics
exports.getMetrics = async (req, res) => {
  try {
    const response = await axios.get(`${AI_SERVICE_URL}/metrics`, {
      timeout: 10000,
      headers: { Authorization: req.headers.authorization },
    });
    res.json(response.data);
  } catch (err) {
    if (err.code === "ECONNREFUSED") {
      return res.status(503).json({ message: "AI Service is not running." });
    }
    if (err.response?.status === 404) {
      return res.status(404).json({ message: "Model not trained yet." });
    }
    res
      .status(500)
      .json({ message: "Failed to get metrics", detail: err.message });
  }
};

// POST /api/forecast/predict
exports.predictForecast = async (req, res) => {
  if (req.body?.source === "benchmark" || req.body?.store_id !== undefined) {
    try {
      const response = await axios.post(
        `${AI_SERVICE_URL}/predict`,
        { ...req.body, source: "benchmark" },
        {
          timeout: 60000,
          headers: { Authorization: req.headers.authorization },
        },
      );
      return res.json({
        message: "Benchmark forecast generated",
        data: response.data,
      });
    } catch (err) {
      return res
        .status(err.response?.status || 503)
        .json({
          message: "Benchmark forecast failed",
          detail: err.response?.data?.detail || "AI service unavailable",
        });
    }
  }
  const { product_id, horizon_days = 30 } = req.body;

  if (!Number.isSafeInteger(Number(product_id)) || Number(product_id) < 1) {
    return res
      .status(400)
      .json({ message: "product_id must be a positive integer" });
  }
  if (
    !Number.isInteger(Number(horizon_days)) ||
    Number(horizon_days) < 1 ||
    Number(horizon_days) > 90
  ) {
    return res
      .status(400)
      .json({ message: "horizon_days must be an integer between 1 and 90" });
  }

  try {
    const response = await axios.post(
      `${AI_SERVICE_URL}/predict`,
      {
        product_id: parseInt(product_id),
        horizon_days: parseInt(horizon_days),
        ...(req.body.replenishment
          ? { replenishment: req.body.replenishment }
          : {}),
      },
      { timeout: 30000, headers: { Authorization: req.headers.authorization } },
    );

    const forecastData = response.data;

    await saveForecast(product_id, forecastData, req.body.replenishment);

    res.json({
      message: "Forecast generated successfully",
      data: forecastData,
    });
  } catch (err) {
    if (err.code === "ECONNREFUSED") {
      return res
        .status(503)
        .json({
          message:
            "AI Service is not running. Please start the Python service on port 8000.",
        });
    }
    const detail = err.response?.data?.detail || err.message;
    res
      .status(err.response?.status || 500)
      .json({ message: "Prediction failed", detail });
  }
};

exports.benchmarkProxy = (path) => async (req, res) => {
  try {
    const suffix =
      path === "/models/jobs" ? `/${encodeURIComponent(req.params.jobId)}` : "";
    const response = await axios({
      method: req.method,
      url: `${AI_SERVICE_URL}${path}${suffix}`,
      params: req.query,
      data: req.method === "POST" ? req.body : undefined,
      timeout: 60000,
      headers: { Authorization: req.headers.authorization },
    });
    res.status(response.status || 200).json(response.data);
  } catch (err) {
    res
      .status(err.response?.status || 503)
      .json({
        message: "Benchmark request failed",
        detail: err.response?.data?.detail || "AI service unavailable",
      });
  }
};

// GET /api/forecast/results?product_id=1
exports.getForecastResults = async (req, res) => {
  const { product_id } = req.query;
  if (
    !/^[1-9]\d*$/.test(String(product_id)) ||
    Number(product_id) > 2147483647
  ) {
    return res.status(400).json({ message: "product_id is required" });
  }

  try {
    const { rows } = await db.query(
      `SELECT forecast_date, predicted_demand, confidence_interval_lower, confidence_interval_upper, suggested_reorder,
                    model_name, model_version, forecast_run_id
             FROM current_forecast_results
             WHERE product_id = $1 AND forecast_date >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
             ORDER BY forecast_date ASC
             LIMIT 90`,
      [product_id],
    );
    res.json({ product_id: parseInt(product_id), results: rows });
  } catch (err) {
    res
      .status(500)
      .json({
        message: "Failed to fetch forecast results",
        detail: err.message,
      });
  }
};

// GET /api/forecast/sales-history?product_id=1
exports.getSalesHistory = async (req, res) => {
  const { product_id } = req.query;
  if (
    !/^[1-9]\d*$/.test(String(product_id)) ||
    Number(product_id) > 2147483647
  ) {
    return res.status(400).json({ message: "product_id is required" });
  }

  try {
    const response = await axios.get(
      `${AI_SERVICE_URL}/sales-history/${product_id}`,
      { timeout: 10000, headers: { Authorization: req.headers.authorization } },
    );
    res.json(response.data);
  } catch (err) {
    if (err.code === "ECONNREFUSED") {
      try {
        const { rows } = await db.query(
          `SELECT sale_date::text AS sale_date, SUM(quantity_sold) AS quantity_sold
                     FROM sales_history
                     WHERE product_id = $1
                       AND sale_date > (SELECT MAX(sale_date) - 182 FROM sales_history WHERE product_id = $1)
                     GROUP BY sale_date
                     ORDER BY sale_date`,
          [product_id],
        );
        return res.json({ product_id: parseInt(product_id), history: rows });
      } catch (dbErr) {
        return res
          .status(500)
          .json({
            message: "Failed to fetch sales history",
            detail: dbErr.message,
          });
      }
    }
    res
      .status(500)
      .json({ message: "Failed to fetch sales history", detail: err.message });
  }
};

// GET /api/forecast/ai-health
exports.checkAiHealth = async (req, res) => {
  try {
    const response = await axios.get(`${AI_SERVICE_URL}/health`, {
      timeout: 5000,
    });
    res.json({ status: "online", data: response.data });
  } catch {
    res.json({
      status: "offline",
      message: "AI Service is not running on port 8000.",
    });
  }
};
