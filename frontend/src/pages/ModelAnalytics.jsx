import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
} from "chart.js";
import { Bar, Line } from "react-chartjs-2";
import Layout from "../components/Layout";
import { AuthContext } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import "./ModelAnalytics.css";
import OperationalModels from "../components/OperationalModels";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
);
const API = "http://localhost:5000/api/forecast";
const names = {
  xgboost: "XGBoost",
  random_forest: "Random Forest",
  prophet: "Prophet",
  seasonal_naive: "Seasonal naive",
  auto: "Best eligible model",
};
const lightColors = {
  xgboost: "#0f766e",
  random_forest: "#2563eb",
  prophet: "#9333ea",
  seasonal_naive: "#64748b",
};
const darkColors = {
  xgboost: "#14b8a6",
  random_forest: "#3b82f6",
  prophet: "#a855f7",
  seasonal_naive: "#94a3b8",
};
const format = (value, digits = 2) =>
  value == null || !Number.isFinite(Number(value))
    ? "Undefined"
    : Number(value).toFixed(digits);
const errorText = (error) => {
  const detail = error.response?.data?.detail;
  return typeof detail === "string"
    ? detail
    : detail
      ? "Check the supplied values and try again."
      : error.response?.data?.message ||
        "Unable to reach the forecasting service. Start the services and retry.";
};
const buildChartOptions = (isDark) => {
  const tickColor = isDark ? "#94a3b8" : "#475569";
  const gridColor = isDark
    ? "rgba(148, 163, 184, 0.14)"
    : "rgba(15, 23, 42, 0.08)";
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    plugins: {
      legend: {
        position: "bottom",
        labels: { color: isDark ? "#cbd5e1" : "#334155" },
      },
      tooltip: {
        backgroundColor: isDark ? "#162328" : "#172b2a",
        titleColor: "#f8fafc",
        bodyColor: "#e2e8f0",
        borderColor: isDark ? "#345059" : "#172b2a",
        borderWidth: 1,
      },
    },
    scales: {
      x: {
        ticks: { color: tickColor },
        grid: { color: gridColor },
      },
      y: {
        beginAtZero: true,
        ticks: { color: tickColor },
        grid: { color: gridColor },
      },
    },
  };
};

function BarChart({ title, rows, field, unit = "", options, palette }) {
  const data = {
    labels: rows.map((row) => names[row.model]),
    datasets: [
      {
        label: `${title}${unit}`,
        data: rows.map((row) => row[field]),
        backgroundColor: rows.map((row) => palette[row.model]),
      },
    ],
  };
  return (
    <section className="analytics-panel">
      <h2>{title}</h2>
      <div className="analytics-chart">
        <Bar
          data={data}
          options={options}
          role="img"
          aria-label={`${title}: ${rows.map((row) => `${names[row.model]} ${format(row[field])}${unit}`).join(", ")}`}
        />
      </div>
    </section>
  );
}

export default function ModelAnalytics() {
  const { token, user } = useContext(AuthContext);
  const { isDark } = useTheme();
  const palette = isDark ? darkColors : lightColors;
  const chartOptions = useMemo(() => buildChartOptions(isDark), [isDark]);
  const headers = useMemo(
    () => ({ Authorization: `Bearer ${token}` }),
    [token],
  );
  const [report, setReport] = useState(null);
  const [comparison, setComparison] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [job, setJob] = useState(null);
  const [filters, setFilters] = useState({
    product_id: "",
    store_id: "",
    category: "",
    horizon: 7,
    model: "",
  });
  const [trainModels, setTrainModels] = useState([
    "xgboost",
    "random_forest",
    "prophet",
  ]);
  const [submittingTraining, setSubmittingTraining] = useState(false);

  const loadReport = useCallback(
    async (signal) => {
      try {
        const { data } = await axios.get(`${API}/models/metrics`, {
          headers,
          signal,
        });
        setReport(data);
        setError("");
      } catch (err) {
        if (!axios.isCancel(err)) {
          if (err.response?.status === 404) setReport(null);
          else setError(errorText(err));
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [headers],
  );

  useEffect(() => {
    const controller = new AbortController();
    axios
      .get(`${API}/models/metrics`, { headers, signal: controller.signal })
      .then(({ data }) => {
        setReport(data);
        setLoading(false);
      })
      .catch((err) => {
        if (!axios.isCancel(err)) {
          if (err.response?.status !== 404) setError(errorText(err));
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [headers]);

  const activeJobId =
    job && ["queued", "running"].includes(job.status) ? job.job_id : null;
  useEffect(() => {
    if (!activeJobId) return;
    const controller = new AbortController();
    const timer = setInterval(async () => {
      try {
        const { data } = await axios.get(`${API}/models/jobs/${activeJobId}`, {
          headers,
          signal: controller.signal,
        });
        setJob(data);
        if (data.status === "completed") loadReport(controller.signal);
      } catch (err) {
        if (!axios.isCancel(err)) setError(errorText(err));
      }
    }, 2500);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [activeJobId, headers, loadReport]);

  useEffect(() => {
    if (!report) return;
    const controller = new AbortController();
    const params = Object.fromEntries(
      Object.entries(filters).filter(([, value]) => value !== ""),
    );
    axios
      .get(`${API}/models/compare`, {
        headers,
        params,
        signal: controller.signal,
      })
      .then(({ data }) => setComparison(data))
      .catch((err) => {
        if (!axios.isCancel(err)) setError(errorText(err));
      });
    return () => controller.abort();
  }, [filters, report, headers]);

  function filter(field, value) {
    setFilters((previous) => ({ ...previous, [field]: value }));
    setComparison(null);
    setError("");
  }
  async function train() {
    setError("");
    setSubmittingTraining(true);
    try {
      const { data } = await axios.post(
        `${API}/train`,
        { source: "benchmark", models: trainModels },
        { headers },
      );
      setJob(data.data);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSubmittingTraining(false);
    }
  }
  const rows = comparison?.comparisons || [];
  const overview =
    report?.evaluations.filter(
      (e) =>
        e.level === "overall" &&
        e.partition === "testing" &&
        e.model !== "seasonal_naive",
    ) || [];
  const series = report?.eligible_series || [];
  const matching = series.filter(
    (s) =>
      (!filters.category || s.category === filters.category) &&
      (!filters.store_id || s.store_id === filters.store_id),
  );
  const chartRows = comparison?.observations || [];
  const chartDates = [...new Set(chartRows.map((row) => row.date))].sort();
  const actualLine = {
    label: "Actual sales",
    data: chartDates.map(
      (date) => chartRows.find((row) => row.date === date)?.actual,
    ),
    borderColor: isDark ? "#e6f0ef" : "#172b2a",
    borderWidth: 3,
    pointRadius: 2,
  };
  const predictionLines = [...new Set(chartRows.map((row) => row.model))].map(
    (model) => ({
      label: `${names[model]} backtest`,
      data: chartDates.map(
        (date) =>
          chartRows.find((row) => row.date === date && row.model === model)
            ?.predicted,
      ),
      borderColor: palette[model],
      borderDash: [5, 3],
      pointRadius: 1,
    }),
  );
  const categoryNames = ["Electronics", "Furniture"];
  const categoryData = {
    labels: categoryNames,
    datasets: rows.map((row) => ({
      label: names[row.model],
      backgroundColor: palette[row.model],
      data: categoryNames.map(
        (category) =>
          comparison?.categories.find(
            (c) => c.category === category && c.model === row.model,
          )?.mae ?? null,
      ),
    })),
  };

  return (
    <Layout>
      <main className="analytics-page">
        <header className="analytics-heading">
          <div>
            <h1>AI Model Analytics</h1>
          </div>
          <button onClick={() => loadReport()} disabled={loading}>
            Refresh results
          </button>
        </header>
        <p>
          For product demand and restocking advice, open{" "}
          <Link to="/forecasting">Forecasting</Link>.
        </p>
        <OperationalModels />
        {error && (
          <p className="analytics-error" role="alert">
            {error}
          </p>
        )}
        <section
          className="analytics-panel analytics-experiment"
          aria-labelledby="benchmark-heading"
        >
          <div className="analytics-experiment-intro">
            <h2 id="benchmark-heading">Benchmark experiment</h2>
            <p>
              Train and evaluate XGBoost, Random Forest and Prophet on the same
              Electronics and Furniture dataset. This dataset is used for
              training and testing.
            </p>
          </div>
          {user?.role === "Admin" && (
            <div className="analytics-training">
              <fieldset
                disabled={submittingTraining || !!activeJobId}
                aria-describedby="training-selection-hint"
              >
                <legend>Models to train</legend>
                <div className="analytics-model-options">
                  {["xgboost", "random_forest", "prophet"].map((model) => (
                    <label className="analytics-model-option" key={model}>
                      <input
                        type="checkbox"
                        checked={trainModels.includes(model)}
                        onChange={(event) =>
                          setTrainModels((previous) =>
                            event.target.checked
                              ? [...previous, model]
                              : previous.filter((value) => value !== model),
                          )
                        }
                      />
                      <span>{names[model]}</span>
                    </label>
                  ))}
                </div>
                <p
                  id="training-selection-hint"
                  className="analytics-selection-hint"
                  aria-live="polite"
                >
                  {trainModels.length
                    ? `${trainModels.length} of 3 models selected`
                    : "Select at least one model to train."}
                </p>
              </fieldset>
              <button
                className="analytics-primary analytics-train-button"
                onClick={train}
                disabled={
                  submittingTraining || !!activeJobId || !trainModels.length
                }
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m9 5 10 7-10 7V5Z" />
                </svg>
                {submittingTraining
                  ? "Starting training…"
                  : activeJobId
                    ? "Training in progress…"
                    : "Train selected models"}
              </button>
            </div>
          )}
          {job && (
            <div
              className="analytics-training-status"
              data-status={job.status}
              role="status"
            >
              <strong>{job.status}</strong>
              <span>
                {job.message}
                {job.warning ? ` — ${job.warning}` : ""}
              </span>
            </div>
          )}
          {report && (
            <details className="analytics-methodology">
              <summary>
                <svg
                  className="analytics-methodology-chevron"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m9 5 7 7-7 7" />
                </svg>
                <span>Dataset and evaluation methodology</span>
              </summary>
              <div className="analytics-methodology-content">
                <dl className="analytics-dataset-facts">
                  <div>
                    <dt>Records</dt>
                    <dd>{report.dataset.cleaned_records.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Eligible series</dt>
                    <dd>{report.eligible_series.length}</dd>
                  </div>
                  <div>
                    <dt>Stores</dt>
                    <dd>{report.dataset.stores}</dd>
                  </div>
                </dl>
                <p>Source synthetic status unverified.</p>
                <dl className="analytics-dataset-splits">
                  {Object.entries({
                    training: "Training",
                    validation: "Validation",
                    testing: "Test",
                  }).map(([partition, label]) => (
                    <div key={partition}>
                      <dt>{label}</dt>
                      <dd>{report.split[partition].join(" to ")}</dd>
                    </div>
                  ))}
                </dl>
                <p>
                  {report.protocol}. {report.selection}
                </p>
                <p>
                  WAPE is a percentage; WAPE and R² may be undefined. Timings
                  include tuning, testing fits, and deployment refit. Failed
                  series by model:{" "}
                  {Object.entries(report.models)
                    .map(
                      ([name, metadata]) =>
                        `${names[name]} ${metadata.failed_series}`,
                    )
                    .join(", ")}
                  ; skipped: {report.skipped_series.length}.
                </p>
              </div>
            </details>
          )}
        </section>
        {loading ? (
          <p role="status">Loading experiment results…</p>
        ) : !report ? (
          <section className="analytics-panel">
            <h2>No benchmark results yet</h2>
            <p>
              An Admin can train the selected models after configuring
              FORECAST_DATASET_PATH in the AI service.
            </p>
          </section>
        ) : (
          <>
            <dl className="analytics-overview">
              <div>
                <dt>Models evaluated</dt>
                <dd>{Object.keys(report.models).length}</dd>
              </div>
              <div>
                <dt>Best validation model</dt>
                <dd>{names[report.best_model]}</dd>
              </div>
              <div>
                <dt>Lowest test MAE</dt>
                <dd>{format(Math.min(...overview.map((e) => e.mae)))}</dd>
              </div>
              <div>
                <dt>Lowest test RMSE</dt>
                <dd>{format(Math.min(...overview.map((e) => e.rmse)))}</dd>
              </div>
              <div>
                <dt>Product IDs / series</dt>
                <dd>
                  {report.dataset.product_ids} / {series.length}
                </dd>
              </div>
              <div>
                <dt>Last training</dt>
                <dd className="analytics-date">
                  {new Date(report.trained_at).toLocaleString("en-MY", {
                    timeZone: "Asia/Kuala_Lumpur",
                  })}
                </dd>
              </div>
            </dl>
            <section className="analytics-panel">
              <h2>Product-level analysis</h2>
              <div className="analytics-filters">
                <label>
                  Category
                  <select
                    value={filters.category}
                    onChange={(e) => filter("category", e.target.value)}
                  >
                    <option value="">All categories</option>
                    {categoryNames.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Store
                  <select
                    value={filters.store_id}
                    onChange={(e) => filter("store_id", e.target.value)}
                  >
                    <option value="">All stores</option>
                    {[...new Set(series.map((s) => s.store_id))]
                      .sort()
                      .map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                  </select>
                </label>
                <label>
                  Product
                  <select
                    value={filters.product_id}
                    onChange={(e) => filter("product_id", e.target.value)}
                  >
                    <option value="">All products</option>
                    {[...new Set(matching.map((s) => s.product_id))]
                      .sort()
                      .map((p) => (
                        <option key={p}>{p}</option>
                      ))}
                  </select>
                </label>
                <label>
                  Forecast horizon
                  <select
                    value={filters.horizon}
                    onChange={(e) => filter("horizon", Number(e.target.value))}
                  >
                    <option value={7}>7 days</option>
                    <option value={30}>30 days</option>
                  </select>
                </label>
                <label>
                  Model filter
                  <select
                    value={filters.model}
                    onChange={(e) => filter("model", e.target.value)}
                  >
                    <option value="">All evaluated models</option>
                    {[...Object.keys(report.models), "seasonal_naive"].map(
                      (m) => (
                        <option key={m} value={m}>
                          {names[m]}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              </div>
            </section>
            <section className="analytics-panel">
              <h2>Model performance comparison</h2>
              <p>
                Held-out test observations for the active filters. Model
                selection uses validation results.
              </p>
              {!comparison ? (
                <p role="status">Loading comparison…</p>
              ) : !rows.length ? (
                <p>
                  No eligible series matches these filters. Change the product,
                  store or category.
                </p>
              ) : (
                <div className="analytics-table">
                  <table>
                    <caption>
                      Test performance, {filters.horizon}-day horizon
                    </caption>
                    <thead>
                      <tr>
                        <th>Model</th>
                        <th>MAE</th>
                        <th>RMSE</th>
                        <th>WAPE (%)</th>
                        <th>R²</th>
                        <th>Training (s)</th>
                        <th>Prediction (s)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.model}>
                          <th scope="row">{names[row.model]}</th>
                          <td>{format(row.mae)}</td>
                          <td>{format(row.rmse)}</td>
                          <td>{format(row.wape)}</td>
                          <td>{format(row.r2, 3)}</td>
                          <td>
                            {row.model === "seasonal_naive"
                              ? "No fitting"
                              : format(row.training_duration)}
                          </td>
                          <td>
                            {row.model === "seasonal_naive"
                              ? "—"
                              : format(row.prediction_duration)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            {rows.length > 0 && (
              <div className="analytics-grid">
                <BarChart
                  title="MAE comparison"
                  rows={rows}
                  field="mae"
                  options={chartOptions}
                  palette={palette}
                />
                <BarChart
                  title="RMSE comparison"
                  rows={rows}
                  field="rmse"
                  options={chartOptions}
                  palette={palette}
                />
                <section className="analytics-panel analytics-wide">
                  <h2>Actual vs predicted demand</h2>
                  <p>
                    {chartRows.length
                      ? `${chartRows[0].product_id} / ${chartRows[0].store_id}, forecast origin ${chartRows[0].origin}. Solid line: observed sales; dashed lines: out-of-sample predictions.`
                      : "No observations available."}
                  </p>
                  <div className="analytics-chart">
                    <Line
                      data={{
                        labels: chartDates,
                        datasets: [actualLine, ...predictionLines],
                      }}
                      options={chartOptions}
                      role="img"
                      aria-label="Actual daily sales compared with each model's backtest predictions. Exact values follow."
                    />
                  </div>
                  <details>
                    <summary>View daily comparison data</summary>
                    <div className="analytics-table">
                      <table>
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Model</th>
                            <th>Actual</th>
                            <th>Predicted</th>
                          </tr>
                        </thead>
                        <tbody>
                          {chartRows.map((row) => (
                            <tr key={`${row.date}-${row.model}`}>
                              <td>{row.date}</td>
                              <td>{names[row.model]}</td>
                              <td>{format(row.actual)}</td>
                              <td>{format(row.predicted)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </section>
                <section className="analytics-panel">
                  <h2>Category MAE</h2>
                  <div className="analytics-chart">
                    <Bar
                      data={categoryData}
                      options={chartOptions}
                      role="img"
                      aria-label="MAE by product category. Exact values follow."
                    />
                  </div>
                  <details>
                    <summary>View category metrics</summary>
                    {comparison.categories.map((row) => (
                      <p key={`${row.model}-${row.category}`}>
                        {row.category}, {names[row.model]}: MAE{" "}
                        {format(row.mae)}, RMSE {format(row.rmse)}
                      </p>
                    ))}
                  </details>
                </section>
                <BarChart
                  title="Training time"
                  unit=" (seconds)"
                  rows={rows.filter((row) => row.model !== "seasonal_naive")}
                  field="training_duration"
                  options={chartOptions}
                  palette={palette}
                />
              </div>
            )}
            {report.skipped_series.length > 0 && (
              <section className="analytics-panel">
                <h2>Evaluation coverage</h2>
                <details>
                  <summary>Ineligible series and reasons</summary>
                  {report.skipped_series.map((s) => (
                    <p key={`${s.product_id}-${s.store_id}`}>
                      {s.product_id}/{s.store_id}: {s.reason}
                    </p>
                  ))}
                </details>
              </section>
            )}
          </>
        )}
      </main>
    </Layout>
  );
}
