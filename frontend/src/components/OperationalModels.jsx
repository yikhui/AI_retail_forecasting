import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { AuthContext } from '../context/AuthContext';
import '../pages/Forecasting.css';

const API = 'http://localhost:5000/api/forecast';
const names = { xgboost: 'XGBoost', random_forest: 'Random Forest', prophet: 'Prophet' };
const number = value => value == null ? 'Undefined' : Number(value).toFixed(3);
const errorText = err => typeof err.response?.data?.detail === 'string' ? err.response.data.detail : err.response?.data?.message || 'Request failed. Check the AI service and retry.';

export default function OperationalModels() {
  const { token, user } = useContext(AuthContext);
  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(null);
  const load = useCallback(async signal => {
    try { const { data } = await axios.get(`${API}/operational/models`, { headers, signal }); setState(data); }
    catch (err) { if (!axios.isCancel(err)) setError(errorText(err)); }
  }, [headers]);
  useEffect(() => {
    const controller = new AbortController();
    axios.get(`${API}/operational/models`, { headers, signal: controller.signal })
      .then(({ data }) => setState(data))
      .catch(err => { if (!axios.isCancel(err)) setError(errorText(err)); });
    return () => controller.abort();
  }, [headers]);
  const jobId = job && ['queued', 'running'].includes(job.status) ? job.job_id : null;
  useEffect(() => {
    if (!jobId) return;
    const controller = new AbortController();
    const timer = setInterval(async () => {
      try {
        const { data } = await axios.get(`${API}/models/jobs/${jobId}`, { headers, signal: controller.signal });
        setJob(data); if (data.status === 'completed') load(controller.signal);
      } catch (err) { if (!axios.isCancel(err)) setError(errorText(err)); }
    }, 2500);
    return () => { controller.abort(); clearInterval(timer); };
  }, [jobId, headers, load]);
  async function action(activate = false) {
    setBusy(true); setError('');
    try {
      const { data } = await axios.post(`${API}/operational/${activate ? 'activate' : 'train'}`, activate ? { run_id: state.candidate.run_id } : {}, { headers });
      if (activate) await load(); else setJob(data);
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  }
  const report = state?.candidate || state?.active;
  return <section className="forecast-panel" aria-labelledby="operational-models-title">
    <h2 id="operational-models-title">Models trained on Supabase sales</h2>
    <p>Train all three models on the same daily product sales, with shared chronological validation and test windows. New sales become available for the next Admin-initiated training run.</p>
    <p>Active version: {state ? state.active?.run_id || 'No operational models trained yet' : 'Loading…'}. {state?.active && `Selected model: ${names[state.active.best_model]}.`}</p>
    {user?.role === 'Admin' && <div className="forecast-submit"><button disabled={busy || !!jobId} onClick={() => action()}>{busy || jobId ? 'Training request in progress…' : 'Train three models on latest sales'}</button>
      {state?.candidate && state.candidate.run_id !== state.active?.run_id && <button disabled={busy || !!jobId} onClick={() => action(true)}>Activate reviewed candidate</button>}</div>}
    {job && <p role="status">{job.status}: {job.message}</p>}
    {error && <p className="forecast-error" role="alert">{error}</p>}
    {report && <><p>Latest evaluated version: {report.run_id}. Best validation MAE: {names[report.best_model]}. Evaluation covers recursive 7-day demand; longer forecasts have not been separately evaluated.</p>
      <div className="forecast-table"><table><caption>Held-out results for the latest evaluated version</caption><thead><tr><th>Model</th><th>Partition</th><th>MAE</th><th>RMSE</th><th>R²</th><th>WAPE (%)</th></tr></thead><tbody>
        {report.evaluations.map(row => <tr key={`${row.model}-${row.partition}`}><td>{names[row.model]}</td><td>{row.partition}</td><td>{number(row.mae)}</td><td>{number(row.rmse)}</td><td>{number(row.r2)}</td><td>{number(row.wape)}</td></tr>)}
      </tbody></table></div><p>First training activates its evaluated best model. Later runs preserve the active version until an Admin activates the reviewed candidate. Previous versions remain on the server.</p>
      {!!report.skipped_series.length && <p>{report.skipped_series.length} products were excluded for insufficient common training or evaluation observations.</p>}</>}
  </section>;
}
