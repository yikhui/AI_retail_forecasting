import { useContext, useEffect, useState } from 'react';
import axios from 'axios';
import Layout from '../components/Layout';
import { AuthContext } from '../context/AuthContext';
import './Sales.css';

const API = 'http://localhost:5000/api';

export default function Recommendations() {
  const { token } = useContext(AuthContext);
  const [products, setProducts] = useState([]);
  const [productId, setProductId] = useState('');
  const [horizon, setHorizon] = useState(30);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    async function loadProducts() {
      try {
        const all = [];
        let page = 1;
        let totalPages = 1;
        do {
          const { data } = await axios.get(`${API}/products`, {
            headers: { Authorization: `Bearer ${token}` },
            params: { page, limit: 100 }, signal: controller.signal,
          });
          all.push(...data.data);
          totalPages = data.pagination.totalPages;
          page += 1;
        } while (page <= totalPages);
        if (!controller.signal.aborted) setProducts(all);
      } catch (err) {
        if (!axios.isCancel(err)) setError('Unable to load products. Reload to retry.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    loadProducts();
    return () => controller.abort();
  }, [token]);

  async function generate(event) {
    event.preventDefault();
    setBusy(true); setError(''); setResult(null);
    const product = products.find(item => String(item.id) === productId);
    try {
      const { data } = await axios.post(`${API}/forecast/predict`, {
        product_id: Number(productId), horizon_days: Number(horizon),
      }, { headers: { Authorization: `Bearer ${token}` }, timeout: 45000 });
      setResult({ ...data.data, product_name: product.product_name });
    } catch (err) {
      setError(err.response?.data?.detail || err.response?.data?.message || 'Unable to generate recommendation. Check your connection and retry.');
    } finally {
      setBusy(false);
    }
  }

  return <Layout><main className="sales-page">
    <h1>Inventory Recommendations</h1>
    <p className="sales-muted">Compare forecast demand for your selected period with current stock.</p>
    <section className="sales-card">
      <form onSubmit={generate} className="sales-actions">
        <label htmlFor="recommendation-product">Product</label>
        <select id="recommendation-product" required value={productId} disabled={loading || busy} onChange={event => { setProductId(event.target.value); setResult(null); }}>
          <option value="">{loading ? 'Loading products…' : 'Select a product'}</option>
          {products.map(product => <option key={product.id} value={product.id}>{product.product_name} ({product.sku})</option>)}
        </select>
        <label htmlFor="recommendation-horizon">Forecast period (days)</label>
        <input id="recommendation-horizon" type="number" min="1" max="90" step="1" required value={horizon} disabled={busy} onChange={event => { setHorizon(event.target.value); setResult(null); }} />
        <button type="submit" disabled={loading || busy || !productId}>{busy ? 'Generating…' : 'Generate recommendation'}</button>
      </form>
      {!loading && products.length === 0 && !error && <p>No products available. Add a product in Inventory first.</p>}
      {error && <p role="alert">{error}</p>}
      <p className="sales-muted">Recommended quantity = forecast demand − current stock when demand exceeds stock; otherwise zero.</p>
    </section>
    {result && <section className="sales-card" aria-live="polite">
      <h2>{result.horizon_days}-day recommendation</h2>
      <div style={{ overflowX: 'auto' }}><table>
        <thead><tr><th>Product</th><th>Current Stock</th><th>Forecast Demand</th><th>Recommended Quantity</th></tr></thead>
        <tbody><tr><td>{result.product_name}</td><td>{result.current_stock}</td><td>{result.total_predicted_demand}</td><td>{result.recommended_reorder}</td></tr></tbody>
      </table></div>
      <p>{result.recommended_reorder > 0 ? 'Reorder recommended.' : 'No reorder needed. Current stock covers forecast demand.'}</p>
      {result.model_data_source === 'synthetic demo' && <p>Forecast uses synthetic demo data. Train on real sales before making purchasing decisions.</p>}
    </section>}
  </main></Layout>;
}
