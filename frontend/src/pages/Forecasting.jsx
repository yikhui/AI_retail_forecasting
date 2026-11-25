import { useState } from "react";
import Layout from "../components/Layout";
import OperationalForecast from "../components/OperationalForecast";
import "./Forecasting.css";

export default function Forecasting() {
  const [revision, setRevision] = useState(0);
  return (
    <Layout>
      <main className="forecast-page">
        <header className="forecast-heading">
          <div>
            <h1>Forecasting</h1>
            <p>Forecast product demand using live sales and inventory.</p>
          </div>
          <button
            type="button"
            className="forecast-reload"
            onClick={() => setRevision((value) => value + 1)}
          >
            Reload models and products
          </button>
        </header>
        <OperationalForecast key={revision} />
      </main>
    </Layout>
  );
}
