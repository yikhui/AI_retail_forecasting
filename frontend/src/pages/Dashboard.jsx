import { useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { AuthContext } from '../context/AuthContext';
import Layout from '../components/Layout';
import './Dashboard.css';

const number = value => Number(value ?? 0).toLocaleString('en-MY', { maximumFractionDigits: 2 });
const money = value => new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR' }).format(value ?? 0);
const shortDate = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-MY', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function StatCard({ title, value, detail, alert }) {
  return <section className={`dashboard-card dashboard-stat${alert ? ' dashboard-stat-alert' : ''}`}>
    <h2>{title}</h2><div className="dashboard-value">{value}</div><p>{detail}</p>
  </section>;
}

function TrendChart({ title, description, data, lines, empty, currency = false }) {
  return <section className="dashboard-card dashboard-chart" aria-label={title}>
    <h2>{title}</h2><p>{description}</p>
    {data.length === 0 ? <div className="dashboard-empty">{empty}</div> : <>
      <div className="dashboard-plot"><ResponsiveContainer width="100%" height="100%">
        <LineChart accessibilityLayer data={data} margin={{ top: 12, right: 16, bottom: 8, left: 4 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#dce5e4" />
          <XAxis dataKey="date" tickFormatter={shortDate} minTickGap={32} tick={{ fontSize: 12 }} />
          <YAxis width={64} tick={{ fontSize: 12 }} domain={[0, 'auto']} tickFormatter={value => currency ? `RM ${number(value)}` : number(value)} />
          <Tooltip labelFormatter={shortDate} formatter={value => currency ? money(value) : number(value)} /><Legend />
          {lines.map(line => <Line key={line.key} dataKey={line.key} name={line.name} stroke={line.color}
            strokeDasharray={line.dashed ? '6 4' : undefined} strokeWidth={2.5} dot={{ r: 2 }} connectNulls={false} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer></div>
      <details className="dashboard-data"><summary>View chart data</summary><div className="dashboard-table-wrap"><table>
        <thead><tr><th scope="col">Date</th>{lines.map(line => <th scope="col" key={line.key}>{line.name}</th>)}</tr></thead>
        <tbody>{data.map(row => <tr key={row.date}><th scope="row">{row.date}</th>{lines.map(line => <td key={line.key}>
          {row[line.key] == null ? 'No observation' : currency ? money(row[line.key]) : number(row[line.key])}
        </td>)}</tr>)}</tbody>
      </table></div></details>
    </>}
  </section>;
}

export default function Dashboard() {
  const { token } = useContext(AuthContext);
  const [days, setDays] = useState('30');
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({ data: null, error: '', loading: true });
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    axios.get('http://localhost:5000/api/dashboard', {
      headers: { Authorization: `Bearer ${token}` }, params: { days }, signal: controller.signal, timeout: 30000,
    }).then(response => setState({ data: response.data, error: '', loading: false })).catch(error => {
      if (!controller.signal.aborted) setState({ data: null, loading: false,
        error: error.response?.data?.message || 'Unable to load dashboard. Check your connection and retry.' });
    });
    return () => controller.abort();
  }, [token, days, revision]);
  function refresh() {
    setState({ data: null, error: '', loading: true });
    setRevision(value => value + 1);
  }
  const { data, loading, error } = state;
  const summary = data?.summary;
  const sales = data?.salesTrend ?? [];
  // Compare equal calendar windows, excluding today's incomplete trading day.
  const yesterday = summary?.today ? Date.parse(`${summary.today}T00:00:00Z`) - 86400000 : 0;
  const windowRows = (start, end) => sales.filter(row => {
    const age = (yesterday - Date.parse(`${row.date}T00:00:00Z`)) / 86400000;
    return age >= start && age < end;
  });
  const recent = windowRows(0, 7), previous = windowRows(7, 14);
  const units = rows => rows.reduce((total, row) => total + Number(row.units), 0);
  const demandChange = Number(days) >= 30 && recent.length === 7 && previous.length === 7 && units(previous) > 0
    ? (units(recent) - units(previous)) / units(previous) * 100 : null;

  return <Layout><main className="dashboard" aria-busy={loading}>
    <header className="dashboard-header"><div>
      <h1>Executive Overview</h1><p>Inventory, sales and saved demand forecasts in one place.</p></div>
      <div className="dashboard-actions"><label>Sales & trend period<select value={days} onChange={event => {
        setState({ data: null, error: '', loading: true }); setDays(event.target.value);
      }}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select></label>
        <button type="button" onClick={refresh} disabled={loading}>Refresh</button></div>
    </header>
    {loading && <div className="dashboard-notice" role="status">Loading dashboard analytics…</div>}
    {error && <div className="dashboard-error" role="alert">{error} <button onClick={refresh}>Retry</button></div>}
    {data && <>
      <div className="dashboard-stats">
        <StatCard title="Total Products" value={number(summary.total_products)} detail="Across the entire product catalog" />
        <StatCard title="Current Inventory" value={number(summary.current_inventory)} detail="Units currently on hand" />
        <StatCard title="Monthly Sales" value={money(summary.monthly_sales)} detail={`${number(summary.monthly_units)} units · current month to date`} />
        <StatCard title="Low Stock Alerts" value={number(summary.low_stock_count)} detail="Products below minimum stock" alert={Number(summary.low_stock_count) > 0} />
      </div>
      <div className="dashboard-grid">
        <section className="dashboard-card"><h2>Forecast Summary</h2>
          {Number(summary.forecast_products) ? <><div className="dashboard-value">{number(summary.forecast_demand)} <small>units</small></div>
            <p>Saved demand for today and the next 29 days, across {number(summary.forecast_products)} products. Coverage depends on saved forecast horizons.</p>
            <p>Last generated: {new Date(summary.forecast_updated_at).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' })} (MYT)</p></>
            : <p className="dashboard-empty">No saved forecasts for the next 30 days.</p>}
          <Link to="/forecasting">Open Forecasting →</Link>
        </section>
        <section className="dashboard-card"><h2>Demand Trends</h2>
          <div className="dashboard-value">{demandChange === null ? 'Insufficient data' : `${demandChange > 0 ? '+' : ''}${number(demandChange)}%`}</div>
          <p>{demandChange === null ? 'Select 30 or 90 days with observations on all 14 completed days to compare demand.' : 'Units sold in the last 7 completed days versus the preceding 7 days.'}</p>
          <p>{number(units(sales))} recorded units in the selected period.</p>
        </section>
      </div>
      <div className="dashboard-grid">
        <TrendChart title="Sales Trend" description={`Recorded daily sales revenue · last ${days} days (RM)`}
          data={sales} lines={[{ key: 'revenue', name: 'Sales revenue (RM)', color: '#0f766e' }]} currency empty="No sales recorded in this period." />
        <TrendChart title="Forecast vs Actual" description="Units for products with saved forecasts. Missing actual observations appear as gaps."
          data={data.forecastComparison} lines={[{ key: 'forecast', name: 'Forecast units', color: '#d97706', dashed: true }, { key: 'actual', name: 'Actual units', color: '#047857' }]}
          empty="Generate forecasts to see predicted demand alongside recorded sales." />
        <TrendChart title="Inventory Trend" description="Daily last-observed stock (units). Unchanged balances carry forward; today's balance is provisional."
          data={data.inventoryTrend} lines={[{ key: 'units', name: 'Inventory units', color: '#0f766e' }]}
          empty={data.inventoryTracking ? 'Stock history starts when inventory is first recorded.' : 'Inventory tracking has not been enabled yet.'} />
        <section className="dashboard-card"><div className="dashboard-section-header"><h2>Low Stock Alerts</h2><Link to="/inventory">View inventory →</Link></div>
          <p>{number(summary.low_stock_count)} products need attention. Showing up to 8 lowest stock balances.</p>
          {!data.lowStock.length ? <div className="dashboard-empty">All products meet their minimum stock levels.</div> : <ul className="dashboard-alerts">
            {data.lowStock.map(item => <li key={item.id}><div><strong>{item.name}</strong><span>{item.brand} · ID {item.id}</span></div>
              <div><strong className="dashboard-danger">{number(item.current_stock)} left</strong><span>Minimum: {number(item.minimum_stock)}</span></div></li>)}
          </ul>}
        </section>
      </div>
      <section className="dashboard-card"><div className="dashboard-section-header"><h2>Top Products</h2><Link to="/sales">View sales →</Link></div>
        <p>Top 5 by units sold in the last {days} days.</p>
        {!data.topProducts.length ? <div className="dashboard-empty">No product sales recorded in this period.</div> : <div className="dashboard-table-wrap"><table>
          <thead><tr><th scope="col">Rank</th><th scope="col">Product</th><th scope="col">Brand</th><th scope="col">Units sold</th><th scope="col">Sales (RM)</th></tr></thead>
          <tbody>{data.topProducts.map((product, index) => <tr key={product.id}><td>{index + 1}</td><th scope="row">{product.name}</th><td>{product.brand}</td><td>{number(product.units)}</td><td>{money(product.revenue)}</td></tr>)}</tbody>
        </table></div>}
      </section>
      <p className="dashboard-footnote">Calendar dates use Asia/Kuala_Lumpur. Imported revenue uses the product price at import time. Saved forecasts may use the bundled demo model; review Forecasting before relying on predictions.</p>
    </>}
  </main></Layout>;
}
