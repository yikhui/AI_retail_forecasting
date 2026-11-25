import { useContext, useEffect, useRef, useState } from "react";
import axios from "axios";
import Layout from "../components/Layout";
import { AuthContext } from "../context/AuthContext";
import { reportCsv } from "../utils/reportCsv";
import "./Reports.css";

const common = [
  ["sku", "SKU"],
  ["name", "Product"],
  ["brand", "Brand"],
  ["category", "Category"],
];
const columns = {
  forecast: [
    ...common,
    ["forecast_date", "Forecast date"],
    ["predicted_demand", "Forecast demand"],
    ["confidence_interval_lower", "Lower bound"],
    ["confidence_interval_upper", "Upper bound"],
    ["model_name", "Model"],
    ["model_version", "Model version"],
    ["generated_at", "Prediction saved at"],
  ],
  inventory: [
    ...common,
    ["supplier", "Supplier"],
    ["unit_price", "Unit price (RM)"],
    ["current_stock", "Current stock"],
    ["minimum_stock", "Minimum stock"],
    ["stock_value", "Stock value (RM)"],
    ["status", "Status"],
    ["last_restock_date", "Last restock date"],
  ],
};
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const number = (value) =>
  new Intl.NumberFormat("en-MY", { maximumFractionDigits: 2 }).format(value);

export default function Reports() {
  const { token } = useContext(AuthContext);
  const [type, setType] = useState("forecast");
  const [filters, setFilters] = useState({
    sku: "",
    startDate: today(),
    endDate: "",
    stock: "all",
  });
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  function reset() {
    request.current?.abort();
    setBusy(false);
    setReport(null);
    setError("");
    setPage(1);
  }
  function update(key, value) {
    reset();
    setFilters((current) => ({ ...current, [key]: value }));
  }
  async function generate(event) {
    event.preventDefault();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setReport(null);
    setPage(1);
    try {
      const params = { sku: filters.sku.trim() };
      if (type === "forecast") {
        if (filters.startDate) params.startDate = filters.startDate;
        if (filters.endDate) params.endDate = filters.endDate;
      } else params.stock = filters.stock;
      const { data } = await axios.get(
        `http://localhost:5000/api/reports/${type}`,
        {
          params,
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        },
      );
      if (!controller.signal.aborted) setReport(data);
    } catch (err) {
      if (!controller.signal.aborted)
        setError(
          err.response?.data?.message ||
            "Unable to generate the report. Check your connection and try again.",
        );
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([reportCsv(columns[report.type], report.rows)], {
        type: "text/csv;charset=utf-8;",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${report.type}-report-${report.generatedAt.slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const rows = report?.rows || [];
  const pages = Math.ceil(rows.length / 20);
  const visible = rows.slice((page - 1) * 20, page * 20);

  return (
    <Layout>
      <main className="reports-page">
        <h1>Reports</h1>
        <p className="reports-muted">
          Review saved forecasts and current inventory, then export your
          results.
        </p>
        <section className="reports-panel" aria-labelledby="report-options">
          <h2 id="report-options">Generate a report</h2>
          <form onSubmit={generate}>
            <div className="reports-filters">
              <label>
                Report type
                <select
                  value={type}
                  onChange={(event) => {
                    reset();
                    setType(event.target.value);
                  }}
                >
                  <option value="forecast">Forecast Report</option>
                  <option value="inventory">Inventory Report</option>
                </select>
              </label>
              <label>
                SKU (optional)
                <input
                  value={filters.sku}
                  maxLength={64}
                  onChange={(event) => update("sku", event.target.value)}
                  placeholder="All products"
                />
              </label>
              {type === "forecast" ? (
                <>
                  <label>
                    From
                    <input
                      type="date"
                      required
                      value={filters.startDate}
                      onChange={(event) =>
                        update("startDate", event.target.value)
                      }
                    />
                  </label>
                  <label>
                    To (optional)
                    <input
                      type="date"
                      min={filters.startDate}
                      value={filters.endDate}
                      onChange={(event) =>
                        update("endDate", event.target.value)
                      }
                    />
                  </label>
                </>
              ) : (
                <label>
                  Stock status
                  <select
                    value={filters.stock}
                    onChange={(event) => update("stock", event.target.value)}
                  >
                    <option value="all">All stock</option>
                    <option value="low">Below minimum</option>
                    <option value="out">Out of stock</option>
                    <option value="in">In stock</option>
                  </select>
                </label>
              )}
            </div>
            <p className="reports-muted reports-note">
              {type === "forecast"
                ? "Latest operational forecast run for each product, with model version. Leave To blank for 30 days from From. Dataset scenarios remain separate. Bounds are unavailable for models without calibrated intervals."
                : "Current inventory balances. Stock value uses the current unit price. Below minimum includes out-of-stock products when their minimum is above zero."}
            </p>
            <button className="reports-primary" disabled={busy} type="submit">
              {busy ? "Generating…" : "Generate report"}
            </button>
          </form>
        </section>
        {error && (
          <p role="alert" className="reports-error">
            {error}
          </p>
        )}
        {busy && <p role="status">Loading report data…</p>}
        {report && (
          <section className="reports-panel" aria-labelledby="report-results">
            <div className="reports-result-heading">
              <div>
                <h2 id="report-results">
                  {report.type === "forecast"
                    ? "Forecast Report"
                    : "Inventory Report"}
                </h2>
                <p className="reports-muted">
                  Generated{" "}
                  {new Date(report.generatedAt).toLocaleString("en-MY", {
                    timeZone: "Asia/Kuala_Lumpur",
                  })}{" "}
                  (MYT)
                </p>
              </div>
              <button onClick={download} disabled={!rows.length}>
                Export CSV ({number(rows.length)} rows)
              </button>
            </div>
            <p role="status">
              {number(rows.length)}{" "}
              {report.type === "forecast" ? "daily predictions" : "products"}
              {" · "}
              {report.type === "forecast"
                ? `${number(rows.reduce((sum, row) => sum + Number(row.predicted_demand), 0))} forecast units`
                : `${number(rows.reduce((sum, row) => sum + Number(row.current_stock), 0))} units · RM ${number(rows.reduce((sum, row) => sum + Number(row.stock_value), 0))} stock value`}
            </p>
            {!rows.length ? (
              <p className="reports-empty">
                No matching records. Adjust your filters
                {report.type === "forecast"
                  ? ". Dataset forecasts are viewed on Forecating"
                  : ""}
                , then generate the report again.
              </p>
            ) : (
              <>
                <p className="reports-muted reports-note">
                  CSV includes all matching rows from this report, across every
                  page.
                </p>
                <div
                  className="reports-table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Report results table"
                >
                  <table>
                    <caption className="reports-caption">
                      {report.type === "forecast"
                        ? "Saved daily demand forecasts"
                        : "Current inventory by product"}
                    </caption>
                    <thead>
                      <tr>
                        {columns[report.type].map(([key, label]) => (
                          <th scope="col" key={key}>
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map((row) => (
                        <tr
                          key={`${row.product_id}-${row.forecast_date || ""}`}
                        >
                          {columns[report.type].map(([key]) => (
                            <td key={key}>
                              {row[key] == null
                                ? "—"
                                : key === "generated_at"
                                  ? new Date(row[key]).toLocaleString("en-MY", {
                                      timeZone: "Asia/Kuala_Lumpur",
                                    })
                                  : typeof row[key] === "number"
                                    ? number(row[key])
                                    : row[key]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="reports-pagination">
                  <span>
                    Page {page} of {pages}
                  </span>
                  <button
                    disabled={page === 1}
                    onClick={() => setPage((value) => value - 1)}
                  >
                    Previous
                  </button>
                  <button
                    disabled={page >= pages}
                    onClick={() => setPage((value) => value + 1)}
                  >
                    Next
                  </button>
                </div>
              </>
            )}
          </section>
        )}
      </main>
    </Layout>
  );
}
