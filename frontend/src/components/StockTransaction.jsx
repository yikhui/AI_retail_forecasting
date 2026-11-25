import { useContext, useState } from "react";
import axios from "axios";
import { AuthContext } from "../context/AuthContext";
import ProductSkuPicker from "./ProductSkuPicker";
import "./StockTransaction.css";

export default function StockTransaction({ onComplete }) {
  const { token } = useContext(AuthContext);
  const [product, setProduct] = useState(null);
  const [quantity, setQuantity] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    if (!product) {
      setError("Choose an existing product first.");
      setBusy(false);
      return;
    }
    try {
      const { data } = await axios.post(
        "http://localhost:5000/api/products/receipts",
        { sku: product.sku, quantity: Number(quantity) },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setMessage(
        `${data.message}. Current stock: ${data.current_stock} units.`,
      );
      setProduct((previous) => ({
        ...previous,
        current_stock: data.current_stock,
      }));
      setQuantity("");
      onComplete?.();
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Unable to record transaction. Check your connection and retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  const amount = Number(quantity);
  return (
    <section className="receive-stock" aria-labelledby="receive-stock-title">
      <header className="receive-stock-header">
        <div>
          <h2 id="receive-stock-title">Receive stock</h2>
          <p>Find a product and enter the units received.</p>
        </div>
        <span>Saved directly to inventory</span>
      </header>
      <form onSubmit={submit}>
        <fieldset className="receive-stock-fields" disabled={busy}>
          <ProductSkuPicker
            selected={product}
            disabled={busy}
            onSelect={(item) => {
              setProduct(item);
              setMessage("");
              setError("");
            }}
          />
          <div className="receive-stock-quantity">
            <label htmlFor="receipt-quantity">Units received</label>
            <input
              id="receipt-quantity"
              required
              type="number"
              min={1}
              max={2147483647}
              step={1}
              placeholder="0"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
            />
          </div>
          <button
            className="receive-stock-submit"
            type="submit"
            disabled={busy || !product}
          >
            {busy ? "Saving receipt…" : "Record receipt"}
          </button>
        </fieldset>
      </form>
      {product && (
        <div className="receive-stock-preview">
          <strong>{product.product_name}</strong>
          <span>
            On hand <b>{Number(product.current_stock || 0).toLocaleString()}</b>
          </span>
          {Number.isInteger(amount) && amount > 0 && (
            <span>
              After receipt{" "}
              <b>
                {(Number(product.current_stock || 0) + amount).toLocaleString()}{" "}
                units
              </b>
            </span>
          )}
        </div>
      )}
      {!product && (
        <p className="receive-stock-hint">
          Search by SKU or name, or open the dropdown to choose an existing
          product.
        </p>
      )}
      {message && (
        <p className="receive-stock-success" role="status">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="receive-stock-error">
          {error}
        </p>
      )}
    </section>
  );
}
