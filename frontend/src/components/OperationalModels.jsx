import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { AuthContext } from "../context/AuthContext";
import "./OperationalModels.css";

const API = "http://localhost:5000/api/forecast";
const names = {
  xgboost: "XGBoost",
  random_forest: "Random Forest",
  prophet: "Prophet",
};
const number = (value) =>
  value == null ? "Undefined" : Number(value).toFixed(3);
const errorText = (err) =>
  typeof err.response?.data?.detail === "string"
    ? err.response.data.detail
    : err.response?.data?.message ||
      "Request failed. Check the AI service and retry.";

export default function OperationalModels() {
  const { token, user } = useContext(AuthContext);
  const headers = useMemo(
    () => ({ Authorization: `Bearer ${token}` }),
    [token],
  );
  const [state, setState] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(null);
  const load = useCallback(
    async (signal) => {
      try {
        const { data } = await axios.get(`${API}/operational/models`, {
          headers,
          signal,
        });
        setState(data);
      } catch (err) {
        if (!axios.isCancel(err)) setError(errorText(err));
      }
    },
    [headers],
  );
  useEffect(() => {
    const controller = new AbortController();
    axios
      .get(`${API}/operational/models`, { headers, signal: controller.signal })
      .then(({ data }) => setState(data))
      .catch((err) => {
        if (!axios.isCancel(err)) setError(errorText(err));
      });
    return () => controller.abort();
  }, [headers]);
  const jobId =
    job && ["queued", "running"].includes(job.status) ? job.job_id : null;
  useEffect(() => {
    if (!jobId) return;
    const controller = new AbortController();
    const timer = setInterval(async () => {
      try {
        const { data } = await axios.get(`${API}/models/jobs/${jobId}`, {
          headers,
          signal: controller.signal,
        });
        setJob(data);
        if (data.status === "completed") load(controller.signal);
      } catch (err) {
        if (!axios.isCancel(err)) setError(errorText(err));
      }
    }, 2500);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [jobId, headers, load]);
  async function action(activate = false) {
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.post(
        `${API}/operational/${activate ? "activate" : "train"}`,
        activate ? { run_id: state.candidate.run_id } : {},
        { headers },
      );
      if (activate) await load();
      else setJob(data);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  const report = state?.candidate || state?.active;
  const hasCandidate =
    state?.candidate && state.candidate.run_id !== state.active?.run_id;
  return (
    <section
      className="model-training"
      aria-labelledby="operational-models-title"
    >
      <header className="model-training-header">
        <h2 id="operational-models-title">Modal Training</h2>
        <span className="model-training-badge" data-active={!!state?.active}>
          <span aria-hidden="true" />
          {!state
            ? "Awaiting model data"
            : state.active
              ? "Active version available"
              : "Not trained yet"}
        </span>
      </header>
      <div className="model-training-workspace">
        <div className="model-training-setup">
          <p>Train forecasting models on your latest daily product sales.</p>
          <ul
            className="model-training-models"
            aria-label="Models included in each run"
          >
            {Object.entries(names).map(([key, name]) => (
              <li key={key}>{name}</li>
            ))}
          </ul>
          {user?.role === "Admin" ? (
            <button
              className="model-training-start"
              disabled={busy || !!jobId}
              onClick={() => action()}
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
              {jobId
                ? "Training in progress…"
                : busy
                  ? "Submitting request…"
                  : "Train on latest sales"}
            </button>
          ) : (
            <p className="model-training-note">
              An Admin can start a new training run.
            </p>
          )}
        </div>
        <dl className="model-training-version">
          <div>
            <dt>Active version</dt>
            <dd className="model-training-run">
              {!state
                ? "Loading…"
                : state.active?.run_id || "No active version"}
            </dd>
          </div>
          <div>
            <dt>Selected model</dt>
            <dd>
              {state?.active
                ? names[state.active.best_model]
                : "Available after training"}
            </dd>
          </div>
        </dl>
      </div>
      {job && (
        <div
          className="model-training-feedback"
          data-status={job.status}
          role="status"
        >
          <strong>{job.status}</strong>
          <span>{job.message}</span>
        </div>
      )}
      {error && (
        <p className="model-training-error" role="alert">
          {error}
        </p>
      )}
      {report && (
        <>
          <div className="model-training-results-header">
            <div>
              <h3>Evaluation results</h3>
              <p>
                Latest evaluated version{" "}
                <span className="model-training-run">{report.run_id}</span>
              </p>
            </div>
            <span className="model-training-winner">
              Best validation MAE: <strong>{names[report.best_model]}</strong>
            </span>
          </div>
          {hasCandidate && (
            <div className="model-training-candidate">
              <div>
                <strong>Candidate ready for review</strong>
                <p>
                  Your active version stays in use until this candidate is
                  activated.
                </p>
              </div>
              {user?.role === "Admin" && (
                <button disabled={busy || !!jobId} onClick={() => action(true)}>
                  Activate reviewed candidate
                </button>
              )}
            </div>
          )}
          <div
            className="model-training-table"
            role="region"
            aria-label="Model evaluation results"
            tabIndex={0}
          >
            <table>
              <caption>
                Held-out results for the latest evaluated version
              </caption>
              <thead>
                <tr>
                  <th scope="col">Model</th>
                  <th scope="col">Partition</th>
                  <th scope="col">MAE</th>
                  <th scope="col">RMSE</th>
                  <th scope="col">R²</th>
                  <th scope="col">WAPE (%)</th>
                </tr>
              </thead>
              <tbody>
                {report.evaluations.map((row) => (
                  <tr key={`${row.model}-${row.partition}`}>
                    <th scope="row">{names[row.model]}</th>
                    <td>
                      <span className="model-training-partition">
                        {row.partition}
                      </span>
                    </td>
                    <td>{number(row.mae)}</td>
                    <td>{number(row.rmse)}</td>
                    <td>{number(row.r2)}</td>
                    <td>{number(row.wape)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="model-training-note">
            Selection uses validation MAE. Previous versions remain on the
            server.
          </p>
          {!!report.skipped_series.length && (
            <p className="model-training-note">
              {report.skipped_series.length} products were excluded for
              insufficient common training or evaluation observations.
            </p>
          )}
        </>
      )}
      {state && !report && (
        <div className="model-training-empty">
          <strong>No evaluation results yet</strong>
          <p>
            Results for all three models will appear here after the first
            training run.
          </p>
        </div>
      )}
    </section>
  );
}
