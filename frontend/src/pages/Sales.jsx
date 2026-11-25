import { useContext, useEffect, useRef, useState } from "react";
import axios from "axios";
import Layout from "../components/Layout";
import { AuthContext } from "../context/AuthContext";
import "./Sales.css";

const API = "http://localhost:5000/api/sales";
export default function Sales() {
  const { token } = useContext(AuthContext);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [errors, setErrors] = useState([]);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [pagination, setPagination] = useState({ total: 0, totalPages: 0 });
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({
    sku: "",
    startDate: "",
    endDate: "",
  });
  const [refresh, setRefresh] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    axios
      .get(API, {
        headers: { Authorization: `Bearer ${token}` },
        params: { ...filters, page, limit: 20 },
        signal: controller.signal,
      })
      .then(({ data }) => {
        setRecords(data.data);
        setPagination(data.pagination);
        setListError("");
      })
      .catch((error) => {
        if (!axios.isCancel(error)) {
          setListError(
            error.response?.data?.message || "Unable to load sales records",
          );
          setRecords([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [token, filters, page, refresh]);

  const upload = async (action) => {
    setBusy(true);
    setMessage("");
    setUploadError("");
    setErrors([]);
    try {
      const form = new FormData();
      form.append("file", file);
      const { data } = await axios.post(`${API}/${action}`, form, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setMessage(
        action === "validate"
          ? `${data.validRows} rows passed validation and stock checks. Ready to import.`
          : `${data.importedRows} sales records imported. ${data.deductedUnits} units deducted from inventory.`,
      );
      if (action === "import") {
        setFile(null);
        inputRef.current.value = "";
        setPage(1);
        setLoading(true);
        setRefresh((v) => v + 1);
      }
    } catch (error) {
      const data = error.response?.data;
      setUploadError(
        (data?.message || "Upload failed. Check your connection.") +
          (data?.errorCount > 100
            ? ` Showing the first 100 of ${data.errorCount} errors.`
            : ""),
      );
      setErrors(data?.errors || []);
    } finally {
      setBusy(false);
    }
  };
  const filter = (name, value) => {
    setLoading(true);
    setPage(1);
    setFilters((v) => ({ ...v, [name]: value }));
  };

  return (
    <Layout>
      <main className="sales-page">
        <h1>Sales Management</h1>
        <p className="sales-muted">
          Import historical sales and review your sales records.
        </p>
        <section className="sales-card" aria-labelledby="import-title">
          <h2 id="import-title">Upload historical sales</h2>
          <p>
            UTF-8 CSV, up to 2 MB and 10,000 rows. One record per product per
            date.
          </p>
          <code>date,sku,brand,category,units_sold,promotion_flag</code>
          <p className="sales-muted">
            Use YYYY-MM-DD dates, existing SKUs and matching brands/categories,
            nonnegative whole units, and 0 or 1 for promotions. Dates must be
            today or earlier. Duplicate records are rejected. All rows must pass
            validation before import.
          </p>
          <p className="sales-muted">
            Importing deducts the uploaded units from current inventory. All
            products must have enough stock; otherwise the entire import is
            rejected. Duplicate product/date records are rejected to prevent
            repeat deductions. Sales amounts use the product’s current price.
          </p>
          <a href="/sales_template.csv" download>
            Download CSV template
          </a>
          <div className="sales-actions">
            <label htmlFor="sales-file">CSV file</label>
            <input
              id="sales-file"
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(e) => {
                const selected = e.target.files[0];
                setMessage("");
                setErrors([]);
                setUploadError("");
                if (
                  selected &&
                  (!/\.csv$/i.test(selected.name) ||
                    selected.size > 2 * 1024 * 1024)
                ) {
                  setFile(null);
                  setUploadError("Choose a CSV file up to 2 MB.");
                } else setFile(selected || null);
              }}
            />
            <button disabled={!file || busy} onClick={() => upload("validate")}>
              Validate CSV
            </button>
            <button
              className="sales-primary"
              disabled={!file || busy}
              onClick={() => upload("import")}
            >
              {busy ? "Processing…" : "Import sales"}
            </button>
          </div>
          {message && (
            <p role="status" className="sales-success">
              {message}
            </p>
          )}
          {uploadError && (
            <p role="alert" className="sales-error">
              {uploadError}
            </p>
          )}
          {errors.length > 0 && (
            <ul className="sales-errors">
              {errors.map((e, i) => (
                <li key={i}>
                  Row {e.row}: {e.message}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="sales-card" aria-labelledby="records-title">
          <h2 id="records-title">Sales records</h2>
          <div className="sales-actions">
            <label>
              SKU{" "}
              <input
                type="text"
                value={filters.sku}
                onChange={(e) => filter("sku", e.target.value)}
              />
            </label>
            <label>
              From{" "}
              <input
                type="date"
                value={filters.startDate}
                onChange={(e) => filter("startDate", e.target.value)}
              />
            </label>
            <label>
              To{" "}
              <input
                type="date"
                value={filters.endDate}
                onChange={(e) => filter("endDate", e.target.value)}
              />
            </label>
            <button
              onClick={() => {
                setLoading(true);
                setPage(1);
                setFilters({ sku: "", startDate: "", endDate: "" });
                setRefresh((v) => v + 1);
              }}
            >
              Reset / refresh
            </button>
          </div>
          {listError ? (
            <p role="alert" className="sales-error">
              {listError}
            </p>
          ) : loading ? (
            <p role="status">Loading sales…</p>
          ) : (
            <>
              <div className="sales-table-wrap">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Date",
                        "SKU",
                        "Product",
                        "Brand",
                        "Category",
                        "Units sold",
                        "Promotion",
                        "Amount",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((r) => (
                      <tr key={r.id}>
                        <td>{r.date}</td>
                        <td>{r.sku}</td>
                        <td>{r.product_name}</td>
                        <td>{r.brand}</td>
                        <td>{r.category}</td>
                        <td>{r.units_sold}</td>
                        <td>{r.promotion_flag === 1 ? "Yes" : "No"}</td>
                        <td>{Number(r.total_amount).toFixed(2)}</td>
                      </tr>
                    ))}
                    {!records.length && (
                      <tr>
                        <td colSpan="8">
                          No sales records match these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="sales-actions">
                <span>
                  {pagination.total} records · Page {page} of{" "}
                  {Math.max(1, pagination.totalPages)}
                </span>
                <button
                  disabled={page <= 1}
                  onClick={() => {
                    setLoading(true);
                    setPage((v) => v - 1);
                  }}
                >
                  Previous
                </button>
                <button
                  disabled={page >= pagination.totalPages}
                  onClick={() => {
                    setLoading(true);
                    setPage((v) => v + 1);
                  }}
                >
                  Next
                </button>
              </div>
            </>
          )}
        </section>
      </main>
    </Layout>
  );
}
