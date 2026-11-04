const axios = require('axios');
const db = require('../config/db');

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';

// POST /api/forecast/train
exports.trainModel = async (req, res) => {
    try {
        const response = await axios.post(`${AI_SERVICE_URL}/train`, {}, { timeout: 120000, headers: { Authorization: req.headers.authorization } });
        res.json({ message: 'Model trained successfully', data: response.data });
    } catch (err) {
        if (err.code === 'ECONNREFUSED') {
            return res.status(503).json({ message: 'AI Service is not running. Please start the Python service on port 8000.' });
        }
        const detail = err.response?.data?.detail || err.message;
        res.status(500).json({ message: 'Training failed', detail });
    }
};

// GET /api/forecast/metrics
exports.getMetrics = async (req, res) => {
    try {
        const response = await axios.get(`${AI_SERVICE_URL}/metrics`, { timeout: 10000, headers: { Authorization: req.headers.authorization } });
        res.json(response.data);
    } catch (err) {
        if (err.code === 'ECONNREFUSED') {
            return res.status(503).json({ message: 'AI Service is not running.' });
        }
        if (err.response?.status === 404) {
            return res.status(404).json({ message: 'Model not trained yet.' });
        }
        res.status(500).json({ message: 'Failed to get metrics', detail: err.message });
    }
};

// POST /api/forecast/predict
exports.predictForecast = async (req, res) => {
    const { product_id, horizon_days = 30 } = req.body;

    if (!Number.isSafeInteger(Number(product_id)) || Number(product_id) < 1) {
        return res.status(400).json({ message: 'product_id must be a positive integer' });
    }
    if (!Number.isInteger(Number(horizon_days)) || Number(horizon_days) < 1 || Number(horizon_days) > 90) {
        return res.status(400).json({ message: 'horizon_days must be an integer between 1 and 90' });
    }

    try {
        const response = await axios.post(`${AI_SERVICE_URL}/predict`, {
            product_id: parseInt(product_id),
            horizon_days: parseInt(horizon_days)
        }, { timeout: 30000, headers: { Authorization: req.headers.authorization } });

        const forecastData = response.data;

        // Save daily forecast results to Supabase PostgreSQL
        const connection = await db.connect();
        try {
            await connection.query('BEGIN');

            // Clear old forecasts for this product + horizon
            await connection.query(
                'DELETE FROM forecast_results WHERE product_id = $1 AND forecast_date >= CURRENT_DATE',
                [product_id]
            );

            // Insert new daily predictions
            for (const day of forecastData.predictions) {
                await connection.query(
                    `INSERT INTO forecast_results 
                     (product_id, forecast_date, predicted_demand, confidence_interval_lower, confidence_interval_upper, suggested_reorder)
                     VALUES ($1, $2, $3, $4, $5, $6)`,
                    [
                        product_id,
                        day.date,
                        day.predicted_demand,
                        day.ci_lower,
                        day.ci_upper,
                        forecastData.suggested_reorder
                    ]
                );
            }

            await connection.query('COMMIT');
        } catch (dbErr) {
            await connection.query('ROLLBACK');
            console.error('DB error saving forecasts:', dbErr);
            throw dbErr;
        } finally {
            connection.release();
        }

        res.json({
            message: 'Forecast generated successfully',
            data: forecastData
        });

    } catch (err) {
        if (err.code === 'ECONNREFUSED') {
            return res.status(503).json({ message: 'AI Service is not running. Please start the Python service on port 8000.' });
        }
        const detail = err.response?.data?.detail || err.message;
        res.status(500).json({ message: 'Prediction failed', detail });
    }
};

// GET /api/forecast/results?product_id=1
exports.getForecastResults = async (req, res) => {
    const { product_id } = req.query;
    if (!product_id) {
        return res.status(400).json({ message: 'product_id is required' });
    }

    try {
        const { rows } = await db.query(
            `SELECT forecast_date, predicted_demand, confidence_interval_lower, confidence_interval_upper, suggested_reorder
             FROM forecast_results
             WHERE product_id = $1 AND forecast_date >= CURRENT_DATE
             ORDER BY forecast_date ASC
             LIMIT 90`,
            [product_id]
        );
        res.json({ product_id: parseInt(product_id), results: rows });
    } catch (err) {
        res.status(500).json({ message: 'Failed to fetch forecast results', detail: err.message });
    }
};

// GET /api/forecast/sales-history?product_id=1
exports.getSalesHistory = async (req, res) => {
    const { product_id } = req.query;
    if (!product_id) {
        return res.status(400).json({ message: 'product_id is required' });
    }

    try {
        const response = await axios.get(`${AI_SERVICE_URL}/sales-history/${product_id}`, { timeout: 10000, headers: { Authorization: req.headers.authorization } });
        res.json(response.data);
    } catch (err) {
        if (err.code === 'ECONNREFUSED') {
            // Fallback to direct DB query if AI service is down
            try {
                const { rows } = await db.query(
                    `SELECT sale_date::text AS sale_date, SUM(quantity_sold) AS quantity_sold
                     FROM sales_history
                     WHERE product_id = $1
                       AND sale_date > (SELECT MAX(sale_date) - 182 FROM sales_history WHERE product_id = $1)
                     GROUP BY sale_date
                     ORDER BY sale_date`,
                    [product_id]
                );
                return res.json({ product_id: parseInt(product_id), history: rows });
            } catch (dbErr) {
                return res.status(500).json({ message: 'Failed to fetch sales history', detail: dbErr.message });
            }
        }
        res.status(500).json({ message: 'Failed to fetch sales history', detail: err.message });
    }
};

// GET /api/forecast/ai-health
exports.checkAiHealth = async (req, res) => {
    try {
        const response = await axios.get(`${AI_SERVICE_URL}/health`, { timeout: 5000 });
        res.json({ status: 'online', data: response.data });
    } catch (err) {
        res.json({ status: 'offline', message: 'AI Service is not running on port 8000.' });
    }
};
