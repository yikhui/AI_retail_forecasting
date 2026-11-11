import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { AuthContext } from "../context/AuthContext";
import ReorderRecommendations from "./ReorderRecommendations";

const API = "http://localhost:5000/api/forecast";
const names = {
  auto: "Active best model",
  xgboost: "XGBoost",
  random_forest: "Random Forest",
  prophet: "Prophet",
};
const number = (value) =>
  value == null
    ? "Not available"
    : Number(value).toLocaleString("en-MY", { maximumFractionDigits: 2 });
const errorText = (err) =>
  typeof err.response?.data?.detail === "string"
    ? err.response.data.detail
    : err.response?.data?.message ||
      "Request failed. Check the services and retry.";

export default function OperationalForecast() {
  const { token } = useContext(AuthContext);
  const headers = useMemo(
    () => ({ Authorization: `Bearer ${token}` }),
    [token],
  );
  const [models, setModels] = useState(null);
  const [products, setProducts] = useState([]);
  const [product, setProduct] = useState("");
  const [model, setModel] = useState("auto");
  const [horizon, setHorizon] = useState(30);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [advice, setAdvice] = useState([]);
  const [adviceState, setAdviceState] = useState({
    refreshing: true,
    updatedAt: null,
    error: "",
  });
  const refreshAdvice = useCallback(
    async (signal) => {
      setAdviceState((previous) => ({
        ...previous,
        refreshing: true,
        error: "",
      }));
      try {
        const { data } = await axios.get(`${API}/recommendations`, {
          headers,
          signal,
        });
        setAdvice(data.recommendations);
        setAdviceState({ refreshing: false, updatedAt: Date.now(), error: "" });
      } catch (err) {
        if (!axios.isCancel(err))
          setAdviceState((previous) => ({
            ...previous,
            refreshing: false,
            error: errorText(err),
          }));
      }
    },
    [headers],
  );
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const { data } = await axios.get(`${API}/operational/models`, {
          headers,
          signal: controller.signal,
        });
        setModels(data);
        const all = [];
        for (let page = 1; ; page++) {
          const { data: catalog } = await axios.get(
            "http://localhost:5000/api/products",
            {
              headers,
              signal: controller.signal,
              params: { page, limit: 100 },
            },
          );
          all.push(...catalog.data);
          if (page >= catalog.pagination.totalPages) break;
        }
        setProducts(all);
      } catch (err) {
        if (!axios.isCancel(err)) setError(errorText(err));
      }
    })();
    axios
      .get(`${API}/recommendations`, { headers, signal: controller.signal })
      .then(({ data }) => {
        setAdvice(data.recommendations);
        setAdviceState({ refreshing: false, updatedAt: Date.now(), error: "" });
      })
      .catch((err) => {
        if (!axios.isCancel(err))
          setAdviceState((previous) => ({
            ...previous,
            refreshing: false,
            error: errorText(err),
          }));
      });
    const timer = setInterval(() => refreshAdvice(controller.signal), 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [headers, refreshAdvice]);
  useEffect(() => {
    if (!product) return;
    const controller = new AbortController();
    axios
      .get(`${API}/sales-history`, {
        headers,
        params: { product_id: product },
        signal: controller.signal,
      })
      .then(({ data }) => setHistory(data.history))
      .catch((err) => {
        if (!axios.isCancel(err)) setError(errorText(err));
      });
    return () => controller.abort();
  }, [product, headers]);
  async function generate(compare) {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const { data } = await axios.post(
        `${API}/operational/predict`,
        {
          product_id: Number(product),
          horizon_days: horizon,
          model,
          compare,
          run_id: models.active.run_id,
        },
        { headers, timeout: 60000 },
      );
      setResult(data.data);
      if (!compare) await refreshAdvice();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  const results = result ? result.comparisons || [result] : [];
  return (
    <>
      <section className="forecast-panel">
        <h2>Live product demand</h2>
        {/* <p>
          Uses the latest sales history and current inventory. Saved
          forecasts appear on Dashboard and Reports. Reorder quantities are
          advisory.
        </p> */}
        {models && !models.active && (
          <p>
            An Admin must train the operational models in{" "}
            <Link to="/model-analytics">AI Model Analytics</Link> first.
          </p>
        )}
        {models?.active && (
          <p>
            Active version: {models.active.run_id}. Best Model:{" "}
            {names[models.active.best_model]}. 
            {/* Demand is predicted from today in Malaysia time. */}
          </p>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            generate(false);
          }}
        >
          <fieldset
            className="forecast-controls"
            disabled={busy || !models?.active}
          >
            <label htmlFor="operational-product">Product</label>
            <select
              id="operational-product"
              required
              value={product}
              onChange={(event) => {
                setProduct(event.target.value);
                setResult(null);
                setHistory([]);
              }}
            >
              <option value="">Select product</option>
              {products.map((item) => (
                <option
                  key={item.id}
                  value={item.id}
                  disabled={
                    !models?.active?.product_ids.includes(String(item.id))
                  }
                >
                  {item.sku} — {item.product_name}
                  {!models?.active?.product_ids.includes(String(item.id))
                    ? " (needs training history)"
                    : ""}
                </option>
              ))}
            </select>
            <label htmlFor="operational-model">Forecasting model</label>
            <select
              id="operational-model"
              value={model}
              onChange={(event) => {
                setModel(event.target.value);
                setResult(null);
              }}
            >
              {Object.entries(names).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <label htmlFor="operational-horizon">Forecast period</label>
            <select
              id="operational-horizon"
              value={horizon}
              onChange={(event) => {
                setHorizon(Number(event.target.value));
                setResult(null);
              }}
            >
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
            </select>
            <div className="forecast-submit">
              <button type="submit" disabled={!product || busy}>
                {busy ? "Generating…" : "Generate and save forecast"}
              </button>
              <button
                type="button"
                disabled={!product || busy}
                onClick={() => generate(true)}
              >
                Compare three models
              </button>
            </div>
          </fieldset>
        </form>
        {error && (
          <p className="forecast-error" role="alert">
            {error}
          </p>
        )}
        {!!history.length && (
          <details>
            <summary>Latest sales used for this product</summary>
            <div className="forecast-table">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Units sold</th>
                  </tr>
                </thead>
                <tbody>
                  {history.slice(-30).map((row) => (
                    <tr key={row.sale_date}>
                      <td>{row.sale_date}</td>
                      <td>{number(row.quantity_sold)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>
      {!!results.length && (
        <section className="forecast-panel" aria-live="polite">
          <h2>
            {result.comparisons ? "Three-model comparison" : "Saved forecast"}
          </h2>
          <p>
            {result.comparisons
              ? "Comparison previews do not replace the saved operational forecast."
              : `Forecast run: ${result.forecast_run_id}.`}
          </p>
          <div className="forecast-table">
            <table>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Forecast demand</th>
                  <th>Stock at generation</th>
                  <th>Reorder at generation</th>
                </tr>
              </thead>
              <tbody>
                {results.map((row) => (
                  <tr key={row.model}>
                    <td>{names[row.model]}</td>
                    <td>{number(row.total_predicted_demand)}</td>
                    <td>{number(row.current_stock)}</td>
                    <td>{number(row.suggested_reorder)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {results.map((row) => (
            <details key={row.model}>
              <summary>{names[row.model]} daily predictions</summary>
              {row.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
              <div className="forecast-table">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Predicted units</th>
                    </tr>
                  </thead>
                  <tbody>
                    {row.predictions.map((day) => (
                      <tr key={day.date}>
                        <td>{day.date}</td>
                        <td>{number(day.predicted_demand)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </section>
      )}
      <ReorderRecommendations
        rows={advice}
        {...adviceState}
        onRefresh={() => refreshAdvice()}
      />
    </>
  );
}
