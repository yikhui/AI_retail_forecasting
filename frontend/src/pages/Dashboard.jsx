import { useContext, useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { AuthContext } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import Layout from "../components/Layout";
import "./Dashboard.css";

const number = (value) =>
  Number(value ?? 0).toLocaleString("en-MY", { maximumFractionDigits: 2 });
const money = (value) =>
  new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" }).format(
    value ?? 0,
  );
const shortDate = (value) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString("en-MY", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

const icon = (path) => (
  <svg
    width="18"
    height="18"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={path} />
  </svg>
);
const icons = {
  products: icon(
    "M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z",
  ),
  inventory: icon(
    "M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4",
  ),
  sales: icon("M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"),
  alert: icon(
    "M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z",
  ),
};

function InfoTip({ children }) {
  const id = useId();
  return (
    <span className="dashboard-info">
      <button
        type="button"
        className="dashboard-info-button"
        aria-label="More information"
        aria-describedby={id}
        onKeyDown={(event) =>
          event.key === "Escape" && event.currentTarget.blur()
        }
      >
        i
      </button>
      <span role="tooltip" id={id}>
        {children}
      </span>
    </span>
  );
}

function CardTitle({ title, note, link }) {
  return (
    <div className="dashboard-section-header">
      <div className="dashboard-card-title">
        <h2>{title}</h2>
        {note && <InfoTip>{note}</InfoTip>}
      </div>
      {link}
    </div>
  );
}

function StatCard({ title, value, detail, icon, to, alert }) {
  const className = `dashboard-card dashboard-stat${alert ? " dashboard-stat-alert" : ""}`;
  const body = (
    <>
      <div className="dashboard-stat-top">
        <h2>{title}</h2>
        <span className="dashboard-stat-icon">{icon}</span>
      </div>
      <div className="dashboard-value">{value}</div>
      <p>{detail}</p>
    </>
  );
  return to ? (
    <Link to={to} className={className}>
      {body}
    </Link>
  ) : (
    <section className={className}>{body}</section>
  );
}

function TrendChart({
  title,
  description,
  note,
  data,
  lines,
  empty,
  currency = false,
  hero = false,
}) {
  const { isDark } = useTheme();
  const gridColor = isDark ? "#22343a" : "#dce5e4";
  const tickColor = isDark ? "#94a3b8" : "#475569";
  const axisColor = isDark ? "#345059" : "#cbd5e1";

  return (
    <section
      className={`dashboard-card dashboard-chart${hero ? " dashboard-chart-hero" : ""}`}
      aria-label={title}
    >
      <CardTitle title={title} note={note} />
      <p>{description}</p>
      {data.length === 0 ? (
        <div className="dashboard-empty">{empty}</div>
      ) : (
        <>
          <div className="dashboard-plot">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                accessibilityLayer
                data={data}
                margin={{ top: 12, right: 16, bottom: 8, left: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={gridColor}
                />
                <XAxis
                  dataKey="date"
                  tickFormatter={shortDate}
                  minTickGap={32}
                  tick={{ fontSize: 12, fill: tickColor }}
                  stroke={axisColor}
                />
                <YAxis
                  width={64}
                  tick={{ fontSize: 12, fill: tickColor }}
                  stroke={axisColor}
                  domain={[0, "auto"]}
                  tickFormatter={(value) =>
                    currency ? `RM ${number(value)}` : number(value)
                  }
                />
                <Tooltip
                  labelFormatter={shortDate}
                  formatter={(value) =>
                    currency ? money(value) : number(value)
                  }
                  contentStyle={{
                    backgroundColor: isDark ? "#162328" : "#ffffff",
                    borderColor: isDark ? "#345059" : "#dce5e4",
                    color: isDark ? "#e6f0ef" : "#172b2a",
                    borderRadius: "8px",
                  }}
                  labelStyle={{
                    color: isDark ? "#cbd5e1" : "#475569",
                    fontWeight: 600,
                  }}
                />
                <Legend wrapperStyle={{ color: tickColor }} />
                {lines.map((line) => (
                  <Line
                    key={line.key}
                    dataKey={line.key}
                    name={line.name}
                    stroke={line.color}
                    strokeDasharray={line.dashed ? "6 4" : undefined}
                    strokeWidth={2.5}
                    dot={{ r: 2 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <details className="dashboard-data">
            <summary>View chart data</summary>
            <div className="dashboard-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    {lines.map((line) => (
                      <th scope="col" key={line.key}>
                        {line.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.map((row) => (
                    <tr key={row.date}>
                      <th scope="row">{row.date}</th>
                      {lines.map((line) => (
                        <td key={line.key}>
                          {row[line.key] == null
                            ? "No observation"
                            : currency
                              ? money(row[line.key])
                              : number(row[line.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

export default function Dashboard() {
  const { token } = useContext(AuthContext);
  const { isDark } = useTheme();
  const [days, setDays] = useState("30");
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({ data: null, error: "", loading: true });
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    axios
      .get("http://localhost:5000/api/dashboard", {
        headers: { Authorization: `Bearer ${token}` },
        params: { days },
        signal: controller.signal,
        timeout: 30000,
      })
      .then((response) =>
        setState({ data: response.data, error: "", loading: false }),
      )
      .catch((error) => {
        if (!controller.signal.aborted)
          setState((current) => ({
            ...current,
            loading: false,
            error:
              error.response?.data?.message ||
              "Unable to load dashboard. Check your connection and retry.",
          }));
      });
    return () => controller.abort();
  }, [token, days, revision]);

  const startLoading = () =>
    setState((current) => ({ ...current, error: "", loading: true }));
  function refresh() {
    startLoading();
    setRevision((value) => value + 1);
  }
  const { data, loading, error } = state;
  const summary = data?.summary;
  const sales = data?.salesTrend ?? [];
  const yesterday = summary?.today
    ? Date.parse(`${summary.today}T00:00:00Z`) - 86400000
    : 0;
  const windowRows = (start, end) =>
    sales.filter((row) => {
      const age = (yesterday - Date.parse(`${row.date}T00:00:00Z`)) / 86400000;
      return age >= start && age < end;
    });
  const recent = windowRows(0, 7),
    previous = windowRows(7, 14);
  const units = (rows) =>
    rows.reduce((total, row) => total + Number(row.units), 0);
  const demandChange =
    Number(days) >= 30 &&
    recent.length === 7 &&
    previous.length === 7 &&
    units(previous) > 0
      ? ((units(recent) - units(previous)) / units(previous)) * 100
      : null;

  return (
    <Layout>
      <main className="dashboard" aria-busy={loading}>
        <header className="dashboard-header">
          <div>
            <h1>Executive Overview</h1>
            <p>Inventory, sales and saved demand forecasts in one place.</p>
          </div>
          <div className="dashboard-actions">
            {loading && data && (
              <span className="dashboard-updating" role="status">
                Updating…
              </span>
            )}
            <label>
              Sales & trend period
              <select
                value={days}
                onChange={(event) => {
                  startLoading();
                  setDays(event.target.value);
                }}
              >
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
              </select>
            </label>
            <button type="button" onClick={refresh} disabled={loading}>
              Refresh
            </button>
          </div>
        </header>
        {loading && !data && (
          <div className="dashboard-notice" role="status">
            Loading dashboard analytics…
          </div>
        )}
        {error && (
          <div className="dashboard-error" role="alert">
            {error} <button onClick={refresh}>Retry</button>
          </div>
        )}
        {data && (
          <div className={loading ? "dashboard-stale" : undefined}>
            <div className="dashboard-stats">
              <StatCard
                title="Total Products"
                value={number(summary.total_products)}
                detail="Across the entire catalog"
                icon={icons.products}
                to="/inventory"
              />
              <StatCard
                title="Current Inventory"
                value={number(summary.current_inventory)}
                detail="Units on hand"
                icon={icons.inventory}
                to="/inventory"
              />
              <StatCard
                title="Monthly Sales"
                value={money(summary.monthly_sales)}
                detail={`${number(summary.monthly_units)} units · month to date`}
                icon={icons.sales}
                to="/sales"
              />
              <StatCard
                title="Low Stock"
                value={number(summary.low_stock_count)}
                detail="Products below minimum"
                icon={icons.alert}
                to="/inventory"
                alert={Number(summary.low_stock_count) > 0}
              />
            </div>
            <div className="dashboard-main-grid">
              <TrendChart
                hero
                title="Sales Trend"
                description={`${money(sales.reduce((total, row) => total + Number(row.revenue), 0))} revenue · last ${days} days`}
                note="Imported sales use the product price at import time."
                data={sales}
                lines={[
                  {
                    key: "revenue",
                    name: "Sales revenue (RM)",
                    color: isDark ? "#2dd4bf" : "#0f766e",
                  },
                ]}
                currency
                empty="No sales recorded in this period."
              />
              <div className="dashboard-side">
                <section className="dashboard-card">
                  <CardTitle
                    title="Demand Trend"
                    note="Units sold in the last 7 completed days versus the 7 days before. Today is excluded because trading is still in progress."
                  />
                  {demandChange === null ? (
                    <>
                      <div className="dashboard-value dashboard-value-muted">
                        —
                      </div>
                      <p>
                        {Number(days) < 30
                          ? "Choose 30 or 90 days to compare weeks."
                          : "Not enough sales in the last 14 days to compare."}
                      </p>
                    </>
                  ) : (
                    <>
                      <div
                        className={`dashboard-value ${demandChange >= 0 ? "dashboard-up" : "dashboard-down"}`}
                      >
                        <span aria-hidden="true">
                          {demandChange >= 0 ? "▲" : "▼"}{" "}
                        </span>
                        {demandChange > 0 ? "+" : ""}
                        {number(demandChange)}%
                      </div>
                      <p>Week over week</p>
                    </>
                  )}
                  <p className="dashboard-meta">
                    {number(units(sales))} units sold in the last {days} days
                  </p>
                </section>
                <section className="dashboard-card">
                  <CardTitle
                    title="Operational Forecast Summary"
                    link={<Link to="/reports">Open →</Link>}
                    note="Latest saved operational forecast run for each product, for today and the next 29 days. Model versions appear in Reports."
                  />
                  {Number(summary.forecast_products) ? (
                    <>
                      <div className="dashboard-value">
                        {number(summary.forecast_demand)} <small>units</small>
                      </div>
                      <p>
                        Next 30 days · {number(summary.forecast_products)}{" "}
                        products
                      </p>
                      <p className="dashboard-meta">
                        Generated{" "}
                        {new Date(summary.forecast_updated_at).toLocaleString(
                          "en-MY",
                          {
                            timeZone: "Asia/Kuala_Lumpur",
                            dateStyle: "medium",
                            timeStyle: "short",
                          },
                        )}{" "}
                        MYT
                      </p>
                    </>
                  ) : (
                    <div className="dashboard-empty">
                      No saved forecasts for the next 30 days.
                    </div>
                  )}
                </section>
              </div>
            </div>
            <div className="dashboard-grid">
              <TrendChart
                title="Forecast vs Actual"
                description="Units for products with saved forecasts"
                note="Days where actual sales were not recorded for every forecast product appear as gaps."
                data={data.forecastComparison}
                lines={[
                  {
                    key: "forecast",
                    name: "Forecast units",
                    color: isDark ? "#f59e0b" : "#d97706",
                    dashed: true,
                  },
                  {
                    key: "actual",
                    name: "Actual units",
                    color: isDark ? "#34d399" : "#047857",
                  },
                ]}
                empty="Generate an operational forecast on Forecasting to compare demand with recorded sales."
              />
              <TrendChart
                title="Inventory Trend"
                description="Total stock on hand (units)"
                note="Uses the last recorded balance for each day; unchanged balances carry forward. Today's balance is provisional."
                data={data.inventoryTrend}
                lines={[
                  {
                    key: "units",
                    name: "Inventory units",
                    color: isDark ? "#2dd4bf" : "#0f766e",
                  },
                ]}
                empty={
                  data.inventoryTracking
                    ? "Stock history starts when inventory is first recorded."
                    : "Inventory tracking has not been enabled yet."
                }
              />
            </div>
            <div className="dashboard-grid">
              <section className="dashboard-card">
                <CardTitle
                  title="Low Stock Alerts"
                  link={<Link to="/inventory">View inventory →</Link>}
                />
                <p>
                  {number(summary.low_stock_count)} products need attention
                  {Number(summary.low_stock_count) > 8
                    ? " · 8 lowest shown"
                    : ""}
                </p>
                {!data.lowStock.length ? (
                  <div className="dashboard-empty">
                    All products meet their minimum stock levels.
                  </div>
                ) : (
                  <ul className="dashboard-alerts">
                    {data.lowStock.map((item) => (
                      <li key={item.id}>
                        <div>
                          <strong>{item.name}</strong>
                          <span>
                            {item.brand} · ID {item.id}
                          </span>
                        </div>
                        <div>
                          <strong className="dashboard-danger">
                            {number(item.current_stock)} left
                          </strong>
                          <span>Minimum: {number(item.minimum_stock)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="dashboard-card">
                <CardTitle
                  title="Top Products"
                  link={<Link to="/sales">View sales →</Link>}
                />
                <p>Top 5 by units sold · last {days} days</p>
                {!data.topProducts.length ? (
                  <div className="dashboard-empty">
                    No product sales recorded in this period.
                  </div>
                ) : (
                  <div className="dashboard-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">#</th>
                          <th scope="col">Product</th>
                          <th scope="col" className="dashboard-num">
                            Units
                          </th>
                          <th scope="col" className="dashboard-num">
                            Sales
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.topProducts.map((product, index) => (
                          <tr key={product.id}>
                            <td>{index + 1}</td>
                            <th scope="row">
                              <span className="dashboard-product">
                                {product.name}
                              </span>
                              <span className="dashboard-product-brand">
                                {product.brand}
                              </span>
                            </th>
                            <td className="dashboard-num">
                              {number(product.units)}
                            </td>
                            <td className="dashboard-num">
                              {money(product.revenue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
            <section className="dashboard-card">
              <CardTitle
                title="Reorder Recommendations"
                link={<Link to="/forecasting">Open forecasting</Link>}
              />
              <p>
                Latest saved demand and current stock. Advisory quantities
                update when this dashboard is refreshed.
              </p>
              {!data.recommendations?.length ? (
                <p>No current saved forecasts available.</p>
              ) : (
                <div className="dashboard-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>SKU</th>
                        <th>Product</th>
                        <th>Current stock</th>
                        <th>Recommended reorder</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recommendations.map((row) => (
                        <tr key={row.product_id}>
                          <td>{row.sku}</td>
                          <td>{row.name}</td>
                          <td>{number(row.current_stock)}</td>
                          <td>
                            {row.coverage_complete
                              ? number(row.recommended_reorder)
                              : "Regenerate forecast for policy coverage"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <p className="dashboard-footnote">
              All dates use Malaysia time (MYT).
            </p>
          </div>
        )}
      </main>
    </Layout>
  );
}
