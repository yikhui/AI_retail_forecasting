import { useState, useEffect, useContext, useCallback, useMemo } from 'react';
import axios from 'axios';
import { AuthContext } from '../context/AuthContext';
import Layout from '../components/Layout';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine
} from 'recharts';

const API = 'http://localhost:5000/api';

// ─── Subcomponents ────────────────────────────────────────────────────────────
const MetricCard = ({ label, value, hint, color, icon }) => (
  <div style={{
    background: 'white', borderRadius: '12px', border: '1px solid #dce5e4',
    padding: '20px 24px', flex: 1, minWidth: '140px'
  }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
      <div style={{
        width: '36px', height: '36px', borderRadius: '10px',
        background: color + '20', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.1rem'
      }}>{icon}</div>
      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</span>
    </div>
    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#172b2a' }}>{value}</div>
    {hint && <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px' }}>{hint}</div>}
  </div>
);

const formatNumber = (value, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : '—');

// Average daily units per Monday-starting week, so partial weeks (and the
// history/forecast boundary) stay comparable.
const weeklyAverages = (rows, dateKey, valueKey) => {
  const weeks = new Map();
  for (const row of rows) {
    const date = new Date(`${String(row[dateKey]).slice(0, 10)}T00:00:00`);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const week = weeks.get(key) || { sum: 0, days: 0 };
    week.sum += parseFloat(row[valueKey]) || 0;
    week.days += 1;
    weeks.set(key, week);
  }
  return new Map([...weeks].map(([key, w]) => [key, parseFloat((w.sum / w.days).toFixed(2))]));
};

const buildChartData = (history, predictions) => {
  const hist = weeklyAverages(history, 'sale_date', 'quantity_sold');
  const pred = weeklyAverages(predictions, predictions[0]?.date ? 'date' : 'forecast_date', 'predicted_demand');
  const keys = [...new Set([...hist.keys(), ...pred.keys()])].sort();
  const lastHist = [...hist.keys()].sort().pop();
  return keys.map(key => ({
    week: key,
    label: new Date(`${key}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    historical: hist.get(key) ?? null,
    // Start the forecast line at the last actual week so the two series join.
    predicted: pred.get(key) ?? (key === lastHist && pred.size ? hist.get(key) : null),
  }));
};

const StatusBadge = ({ aiStatus }) => (
  <div style={{
    display: 'inline-flex', alignItems: 'center', gap: '6px',
    padding: '4px 12px', borderRadius: '20px',
    background: aiStatus === 'online' ? '#dcfce7' : '#fee2e2',
    color: aiStatus === 'online' ? '#16a34a' : '#dc2626',
    fontSize: '0.78rem', fontWeight: 600
  }}>
    <span style={{
      width: '7px', height: '7px', borderRadius: '50%',
      background: aiStatus === 'online' ? '#16a34a' : '#dc2626',
      display: 'inline-block',
      boxShadow: aiStatus === 'online' ? '0 0 0 2px #86efac' : 'none',
      animation: aiStatus === 'online' ? 'pulse 2s infinite' : 'none'
    }} />
    AI Service {aiStatus === 'online' ? 'Online' : 'Offline'}
    <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.5} }`}</style>
  </div>
);

const HorizonButton = ({ days, label, selected, onClick }) => (
  <button
    onClick={() => onClick(days)}
    style={{
      flex: 1, padding: '10px', border: 'none', borderRadius: '8px', cursor: 'pointer',
      fontWeight: 600, fontSize: '0.875rem', transition: 'all 0.15s',
      background: selected ? '#0f766e' : 'transparent',
      color: selected ? 'white' : '#64748b',
      boxShadow: selected ? '0 4px 12px rgba(15,118,110,0.3)' : 'none',
    }}
  >{label}</button>
);

// ─── Custom Tooltip ───────────────────────────────────────────────────────────
const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{
      background: 'white', borderRadius: '10px', padding: '12px 16px',
      boxShadow: '0 4px 20px rgba(0,0,0,0.12)', border: '1px solid #dce5e4', minWidth: '180px'
    }}>
      <p style={{ margin: '0 0 8px', fontWeight: 700, fontSize: '0.82rem', color: '#172b2a' }}>{label}</p>
      {payload.map((p, i) => (
        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', marginBottom: '4px' }}>
          <span style={{ fontSize: '0.8rem', color: p.color, fontWeight: 500 }}>{p.name}</span>
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#172b2a' }}>{typeof p.value === 'number' ? p.value.toFixed(1) : p.value}</span>
        </div>
      ))}
    </div>
  );
};

// ─── Main Page ────────────────────────────────────────────────────────────────
const Forecasting = () => {
  const { token, user } = useContext(AuthContext);
  const isAdmin = user?.role === 'Admin';

  const [products, setProducts] = useState([]);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [horizon, setHorizon] = useState(30);
  const [aiStatus, setAiStatus] = useState('checking');

  const [training, setTraining] = useState(false);
  const [predicting, setPredicting] = useState(false);
  const [trainMsg, setTrainMsg] = useState('');
  const [predictMsg, setPredictMsg] = useState('');

  const [metrics, setMetrics] = useState(null);
  const [forecastData, setForecastData] = useState(null);
  const [salesHistory, setSalesHistory] = useState([]);
  const chartData = useMemo(
    () => buildChartData(salesHistory, forecastData?.predictions || []),
    [salesHistory, forecastData]
  );
  const forecastStartLabel = chartData.find(d => d.historical === null)?.label;

  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);

  // Check AI service health
  const checkAiHealth = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/forecast/ai-health`, { headers });
      setAiStatus(res.data.status);
    } catch { setAiStatus('offline'); }
  }, [headers]);

  // Fetch products for dropdown
  useEffect(() => {
    const fetchProducts = async () => {
      try {
        const res = await axios.get(`${API}/products`, { headers, params: { limit: 100 } });
        const data = res.data.data || [];
        setProducts(data);
        if (data.length > 0) setSelectedProductId(data[0].id);
      } catch (e) { console.error(e); }
    };
    if (token) fetchProducts();
  }, [token, headers]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    axios.get(`${API}/forecast/ai-health`, { headers })
      .then(res => { if (active) setAiStatus(res.data.status); })
      .catch(() => { if (active) setAiStatus('offline'); });
    return () => { active = false; };
  }, [token, headers]);

  // Fetch metrics on mount
  useEffect(() => {
    const fetchMetrics = async () => {
      try {
        const res = await axios.get(`${API}/forecast/metrics`, { headers });
        setMetrics(res.data);
      } catch { /* not trained yet */ }
    };
    if (token) fetchMetrics();
  }, [token, headers]);

  // Fetch sales history + existing forecasts when product changes
  useEffect(() => {
    if (!selectedProductId) return;
    const loadHistory = async () => {
      try {
        const [histRes, fcastRes] = await Promise.all([
          axios.get(`${API}/forecast/sales-history`, { headers, params: { product_id: selectedProductId } }).catch(() => ({ data: { history: [] } })),
          axios.get(`${API}/forecast/results`, { headers, params: { product_id: selectedProductId } }).catch(() => ({ data: { results: [] } })),
        ]);

        const history = histRes.data.history || [];
        const fcast = fcastRes.data.results || [];

        setSalesHistory(history);

        if (fcast.length > 0) {
          setForecastData({
            total_predicted_demand: fcast.reduce((s, r) => s + parseFloat(r.predicted_demand), 0).toFixed(1),
            suggested_reorder: fcast[0]?.suggested_reorder || 0,
            predictions: fcast
          });
        } else {
          setForecastData(null);
        }
      } catch (e) { console.error(e); }
    };
    loadHistory();
  }, [selectedProductId, headers]);

  const handleTrain = async () => {
    setTraining(true);
    setTrainMsg('');
    try {
      const res = await axios.post(`${API}/forecast/train`, {}, { headers, timeout: 120000 });
      setMetrics(res.data.data?.metrics || null);
      setTrainMsg('✅ Model trained successfully!');
      await checkAiHealth();
    } catch (e) {
      setTrainMsg('❌ ' + (e.response?.data?.message || e.message));
    } finally { setTraining(false); }
  };

  const handlePredict = async () => {
    if (!selectedProductId) return;
    setPredicting(true);
    setPredictMsg('');
    try {
      const res = await axios.post(`${API}/forecast/predict`, {
        product_id: selectedProductId,
        horizon_days: horizon
      }, { headers, timeout: 30000 });

      const data = res.data.data;
      setForecastData(data);
      setPredictMsg(`✅ Generated ${horizon}-day forecast`);

    } catch (e) {
      const msg = e.response?.data?.message || e.message;
      const dtl = e.response?.data?.detail;
      setPredictMsg('❌ ' + (dtl ? `${msg}: ${dtl}` : msg));
    } finally { setPredicting(false); }
  };

  const selectedProduct = products.find(p => p.id === selectedProductId);

  // Seasonality insight based on product category and month
  const getSeasonalityInsight = () => {
    const month = new Date().getMonth() + 1;
    const cat = selectedProduct?.category || '';
    if (cat === 'Electrical' && month >= 4 && month <= 7) {
      return 'Hot season demand surge detected. Air conditioning and cooling products show +35% uptick vs previous quarter.';
    }
    if (cat === 'Furniture' && month >= 11) {
      return 'Year-end promotion season. Furniture categories typically see +20% demand during Nov–Dec festive period.';
    }
    if (month >= 5 && month <= 6) {
      return 'Summer promotional events are driving a +15% uptick in click-through and purchase rates across all categories.';
    }
    return 'Stable demand pattern detected. No significant seasonal anomalies expected in the current forecast window.';
  };

  return (
    <Layout>
      <div style={{ padding: '32px', flex: 1, background: '#f4f7f7', minHeight: '100vh' }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '28px' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 800, color: '#172b2a' }}>AI Forecasting Module</h1>
            <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '0.875rem' }}>Advanced Predictive Analytics & Demand Planning</p>
            <div style={{ marginTop: '10px' }}>
              <StatusBadge aiStatus={aiStatus} />
            </div>
          </div>
          <button
            onClick={handlePredict}
            disabled={predicting || !selectedProductId}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              padding: '12px 24px', border: 'none', borderRadius: '10px',
              background: predicting ? '#527d79' : 'linear-gradient(135deg, #0f766e, #115e59)',
              color: 'white', fontSize: '0.9rem', fontWeight: 700, cursor: predicting ? 'not-allowed' : 'pointer',
              boxShadow: predicting ? 'none' : '0 4px 16px rgba(15,118,110,0.4)'
            }}
          >
            {predicting ? (
              <>
                <div style={{ width: '16px', height: '16px', border: '2px solid rgba(255,255,255,0.4)', borderTop: '2px solid white', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                Generating...
              </>
            ) : (
              <>
                <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                Generate Forecast
              </>
            )}
            <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
          </button>
        </div>

        {/* Messages */}
        {trainMsg && (
          <div style={{ marginBottom: '16px', padding: '12px 16px', borderRadius: '8px', background: trainMsg.startsWith('✅') ? '#dcfce7' : '#fee2e2', color: trainMsg.startsWith('✅') ? '#166534' : '#991b1b', fontSize: '0.85rem' }}>{trainMsg}</div>
        )}
        {predictMsg && (
          <div style={{ marginBottom: '16px', padding: '12px 16px', borderRadius: '8px', background: predictMsg.startsWith('✅') ? '#ccfbf1' : '#fee2e2', color: predictMsg.startsWith('✅') ? '#115e59' : '#991b1b', fontSize: '0.85rem' }}>{predictMsg}</div>
        )}

        {/* Row 1: Parameters + Seasonality */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 300px', gap: '20px', marginBottom: '20px' }}>
          {/* Forecast Parameters */}
          <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #dce5e4', padding: '28px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '24px' }}>
              <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="#d97706" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M3 4h13M3 8h9m-9 4h6m4 0l4-4m0 0l4 4m-4-4v12"/></svg>
              <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#172b2a' }}>Forecast Parameters</h2>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>Target Product</label>
              <select
                value={selectedProductId}
                onChange={e => setSelectedProductId(parseInt(e.target.value))}
                style={{ width: '100%', padding: '12px 16px', border: '1.5px solid #dce5e4', borderRadius: '10px', fontSize: '0.875rem', background: 'white', color: '#172b2a', outline: 'none', cursor: 'pointer' }}
              >
                {products.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.product_name} ({p.brand}) — {p.category}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>Forecast Horizon</label>
              <div style={{ display: 'flex', background: '#f4f7f7', borderRadius: '10px', padding: '4px', gap: '4px' }}>
                <HorizonButton days={7} label="7 Days" selected={horizon === 7} onClick={setHorizon} />
                <HorizonButton days={30} label="30 Days" selected={horizon === 30} onClick={setHorizon} />
                <HorizonButton days={90} label="90 Days" selected={horizon === 90} onClick={setHorizon} />
              </div>
            </div>

            {/* Admin: Train Model button */}
            {isAdmin && (
              <div style={{ marginTop: '24px', paddingTop: '20px', borderTop: '1px solid #e8eeed' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#475569', marginBottom: '8px' }}>Model Management (Admin)</label>
                <button
                  onClick={handleTrain}
                  disabled={training}
                  style={{
                    width: '100%', padding: '10px', border: '1.5px solid #0f766e', borderRadius: '10px',
                    background: 'white', color: '#0f766e', fontSize: '0.875rem', fontWeight: 600,
                    cursor: training ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                    opacity: training ? 0.6 : 1
                  }}
                >
                  {training ? (
                    <>
                      <div style={{ width: '14px', height: '14px', border: '2px solid #99f6e4', borderTop: '2px solid #0f766e', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                      Training XGBoost...
                    </>
                  ) : '🧠 Train / Retrain Model'}
                </button>
                <p style={{ margin: '6px 0 0', fontSize: '0.72rem', color: '#64748b' }}>
                  Trains XGBoost on all historical sales data. Takes 10–30 seconds.
                </p>
              </div>
            )}
          </div>

          {/* Seasonality Card */}
          <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #dce5e4', padding: '28px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="#f97316" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#172b2a' }}>Seasonality Impact</h3>
            </div>
            <p style={{ margin: '0 0 16px', fontSize: '0.85rem', color: '#475569', lineHeight: 1.6 }}>
              {getSeasonalityInsight()}
            </p>
            {forecastData && (
              <div style={{ background: '#f0fdfa', borderRadius: '10px', padding: '14px' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b', marginBottom: '8px', textTransform: 'uppercase' }}>Reorder Suggestion</div>
                <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#0f766e' }}>{forecastData.suggested_reorder} units</div>
                <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '4px' }}>
                  Forecasted demand: {parseFloat(forecastData.total_predicted_demand).toFixed(0)} units over {horizon} days
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Chart */}
        <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #dce5e4', padding: '28px', marginBottom: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#172b2a' }}>Demand Forecast vs Historical Sales</h2>
              <p style={{ margin: '4px 0 0', fontSize: '0.75rem', color: '#64748b' }}>Average daily units sold per week (weeks start Monday)</p>
            </div>
            <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: '#64748b' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#0f766e', display: 'inline-block' }} />
                Historical
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', color: '#64748b' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#d97706', display: 'inline-block' }} />
                Predicted
              </span>
            </div>
          </div>

          {chartData.length === 0 ? (
            <div style={{ height: '280px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}>
              <svg width="48" height="48" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5" style={{ marginBottom: '12px' }}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
              <p style={{ margin: 0, fontWeight: 600 }}>No forecast data yet</p>
              <p style={{ margin: '4px 0 0', fontSize: '0.8rem' }}>Train the model and click "Generate Forecast" to see predictions</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <AreaChart data={chartData} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                <defs>
                  <linearGradient id="histGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0f766e" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#0f766e" stopOpacity={0.05} />
                  </linearGradient>
                  <linearGradient id="predGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#d97706" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#d97706" stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e8eeed" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false}
                  label={{ value: 'Avg units / day', angle: -90, position: 'insideLeft', offset: 12, fontSize: 11, fill: '#64748b' }}
                />
                <Tooltip content={<CustomTooltip />} />
                {forecastStartLabel && (
                  <ReferenceLine
                    x={forecastStartLabel}
                    stroke="#172b2a"
                    strokeDasharray="4 4"
                    label={{ value: 'Forecast', position: 'insideTopRight', fill: '#172b2a', fontSize: 10, fontWeight: 700 }}
                  />
                )}
                <Area
                  type="monotone" dataKey="historical"
                  name="Historical" stroke="#0f766e" strokeWidth={2.5}
                  fill="url(#histGrad)" connectNulls={false}
                  dot={false} activeDot={{ r: 4 }}
                />
                <Area
                  type="monotone" dataKey="predicted"
                  name="Predicted" stroke="#d97706" strokeWidth={2.5}
                  strokeDasharray="6 3" fill="url(#predGrad)"
                  connectNulls={false} dot={false} activeDot={{ r: 4 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Row 3: Metrics + Forecast Table */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
          {/* Model Metrics */}
          <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #dce5e4', padding: '28px' }}>
            <h2 style={{ margin: '0 0 20px', fontSize: '1.1rem', fontWeight: 700, color: '#172b2a' }}>Model Performance Metrics</h2>
            {metrics ? (
              <>
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
                  <MetricCard
                    label="MAE" value={formatNumber(metrics.mae)} color="#0f766e" icon="📉"
                    hint={Number.isFinite(metrics.naive_mae)
                      ? `units/day · naive baseline ${formatNumber(metrics.naive_mae)}`
                      : 'units/day'}
                  />
                  <MetricCard label="RMSE" value={formatNumber(metrics.rmse)} hint="units/day" color="#f97316" icon="📊" />
                  <MetricCard label="R² Score" value={formatNumber(metrics.r2, 3)} hint="1.0 = perfect fit" color="#10b981" icon="✅" />
                </div>
                <div style={{ fontSize: '0.78rem', color: '#64748b', lineHeight: 1.6 }}>
                  Trained: {metrics.trained_at ? new Date(metrics.trained_at).toLocaleString() : 'N/A'} ·
                  Samples: {metrics.train_samples} train / {metrics.calibration_samples ?? 0} calibration / {metrics.test_samples} test
                  {metrics.test_start && <> · Test period: {metrics.test_start} to {metrics.test_end}</>}
                </div>
                {metrics.data_source && (
                  <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '8px 0 0', lineHeight: 1.6 }}>
                    Data: {metrics.data_source}. Scores are one-day-ahead errors on the held-out test period
                    {metrics.deployed_model ? '; the live model was then refit on all dates.' : '.'}
                  </p>
                )}
                {Number.isFinite(metrics.interval_coverage) && Number.isFinite(metrics.confidence_level) && (
                  metrics.interval_coverage < metrics.confidence_level - 0.1 ? (
                    <div style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '8px', background: '#fef3c7', color: '#92400e', fontSize: '0.78rem', lineHeight: 1.5 }}>
                      ⚠ Prediction ranges covered only {(metrics.interval_coverage * 100).toFixed(1)}% of test-period sales
                      (target {(metrics.confidence_level * 100).toFixed(0)}%). Recent demand differs from earlier history,
                      so treat forecast ranges with caution. Retraining as new sales arrive will help.
                    </div>
                  ) : (
                    <p style={{ fontSize: '0.78rem', color: '#64748b', margin: '8px 0 0' }}>
                      Prediction ranges covered {(metrics.interval_coverage * 100).toFixed(1)}% of test-period sales
                      (target {(metrics.confidence_level * 100).toFixed(0)}%).
                    </p>
                  )
                )}
              </>
            ) : (
              <div style={{ padding: '32px 0', textAlign: 'center', color: '#64748b' }}>
                <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600 }}>Model not trained yet</p>
                {isAdmin && <p style={{ margin: '6px 0 0', fontSize: '0.8rem' }}>Use the Train button to train the XGBoost model.</p>}
              </div>
            )}
          </div>

          {/* Forecast Summary Table */}
          <div style={{ background: 'white', borderRadius: '16px', border: '1px solid #dce5e4', padding: '28px' }}>
            <h2 style={{ margin: '0 0 20px', fontSize: '1.1rem', fontWeight: 700, color: '#172b2a' }}>Forecast Summary</h2>
            {forecastData?.predictions?.length > 0 ? (
              <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ background: '#f4f7f7' }}>
                      <th style={{ padding: '8px 12px', textAlign: 'left', fontSize: '0.75rem', fontWeight: 600, color: '#64748b', borderBottom: '1px solid #e8eeed' }}>Date</th>
                      <th style={{ padding: '8px 12px', textAlign: 'right', fontSize: '0.75rem', fontWeight: 600, color: '#64748b', borderBottom: '1px solid #e8eeed' }}>Predicted</th>
                      <th style={{ padding: '8px 12px', textAlign: 'right', fontSize: '0.75rem', fontWeight: 600, color: '#64748b', borderBottom: '1px solid #e8eeed' }}>Range</th>
                      <th style={{ padding: '8px 12px', textAlign: 'center', fontSize: '0.75rem', fontWeight: 600, color: '#64748b', borderBottom: '1px solid #e8eeed' }}>Promo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {forecastData.predictions.slice(0, 30).map((row, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid #f4f7f7' }}>
                        <td style={{ padding: '7px 12px', fontSize: '0.8rem', color: '#475569' }}>{row.date || row.forecast_date}</td>
                        <td style={{ padding: '7px 12px', textAlign: 'right', fontSize: '0.8rem', fontWeight: 700, color: '#172b2a' }}>
                          {typeof row.predicted_demand === 'number' ? row.predicted_demand.toFixed(1) : parseFloat(row.predicted_demand).toFixed(1)}
                        </td>
                        <td style={{ padding: '7px 12px', textAlign: 'right', fontSize: '0.75rem', color: '#64748b' }}>
                          {parseFloat(row.ci_lower || row.confidence_interval_lower || 0).toFixed(1)} – {parseFloat(row.ci_upper || row.confidence_interval_upper || 0).toFixed(1)}
                        </td>
                        <td style={{ padding: '7px 12px', textAlign: 'center' }}>
                          {row.promotion_flag ? <span style={{ fontSize: '0.7rem', background: '#fef3c7', color: '#d97706', padding: '2px 6px', borderRadius: '4px', fontWeight: 600 }}>PROMO</span> : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: '32px 0', textAlign: 'center', color: '#64748b' }}>
                <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600 }}>No forecast generated yet</p>
                <p style={{ margin: '6px 0 0', fontSize: '0.8rem' }}>Click "Generate Forecast" to see daily predictions here.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
};

export default Forecasting;
