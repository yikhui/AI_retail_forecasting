import { useState, useEffect, useContext, useCallback, useRef } from "react";
import axios from "axios";
import { AuthContext } from "../context/AuthContext";
import Layout from "../components/Layout";
import ProductTable from "../components/ProductTable";
import ProductModal from "../components/ProductModal";
import "./Inventory.css";
import StockTransaction from "../components/StockTransaction";

const Inventory = () => {
  const { token, user } = useContext(AuthContext);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const importInput = useRef(null);
  const importDialog = useRef(null);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [stockFilter, setStockFilter] = useState("");

  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    total: 0,
    totalPages: 1,
    limit: 10,
    page: 1,
  });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);

  const requestId = useRef(0);
  const fetchProducts = useCallback(async () => {
    const id = ++requestId.current;
    try {
      setLoading(true);
      setError("");
      const res = await axios.get("http://localhost:5000/api/products", {
        headers: { Authorization: `Bearer ${token}` },
        params: {
          search,
          category,
          minPrice,
          maxPrice,
          supplierFilter,
          stockFilter,
          page,
          limit: 10,
        },
      });
      if (id !== requestId.current) return;
      setProducts(res.data.data || []);
      if (page > Math.max(1, res.data.pagination.totalPages))
        setPage(Math.max(1, res.data.pagination.totalPages));
      setPagination(res.data.pagination);
    } catch (err) {
      if (id !== requestId.current) return;
      setProducts([]);
      setError(err.response?.data?.message || "Failed to load products.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [
    search,
    category,
    stockFilter,
    minPrice,
    maxPrice,
    supplierFilter,
    page,
    token,
  ]);

  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(() => {
      fetchProducts();
    }, 150);
    return () => {
      clearTimeout(timer);
      requestId.current += 1;
    };
  }, [token, fetchProducts]);

  const handleSave = async (formData) => {
    try {
      if (editingProduct) {
        await axios.put(
          `http://localhost:5000/api/products/${editingProduct.id}`,
          formData,
          { headers: { Authorization: `Bearer ${token}` } },
        );
      } else {
        await axios.post("http://localhost:5000/api/products", formData, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
      setIsModalOpen(false);
      setEditingProduct(null);
      fetchProducts();
    } catch (err) {
      alert(err.response?.data?.message || "Failed to save product.");
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Permanently delete this product?")) return;
    try {
      await axios.delete(`http://localhost:5000/api/products/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      fetchProducts();
    } catch (err) {
      alert(err.response?.data?.message || "Failed to delete.");
    }
  };

  const handleImport = async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    setImporting(true);
    try {
      const data = new FormData();
      data.append("file", file);
      const result = await axios.post(
        "http://localhost:5000/api/products/import",
        data,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      alert(`${result.data.importedRows} products imported.`);
      importDialog.current.close();
      if (page === 1) fetchProducts();
      else setPage(1);
    } catch (error) {
      alert(error.response?.data?.message || "Unable to import products.");
    } finally {
      setImporting(false);
      event.target.value = "";
    }
  };

  const handleExport = () => {
    if (products.length === 0) {
      alert("No products to export.");
      return;
    }
    const headers = [
      "sku",
      "product_name",
      "brand",
      "category",
      "unit_price",
      "supplier",
      "current_stock",
      "minimum_stock",
      "last_restock_date",
    ];
    const csvRows = [];
    csvRows.push(headers.join(","));

    for (const p of products) {
      const row = [
        p.sku,
        p.product_name,
        p.brand,
        p.category,
        p.unit_price,
        p.supplier || "",
        p.current_stock,
        p.minimum_stock,
        p.last_restock_date || "",
      ];
      csvRows.push(
        row
          .map((value) => '"' + String(value ?? "").replaceAll('"', '""') + '"')
          .join(","),
      );
    }

    const csvData = csvRows.join("\n");
    const blob = new Blob([csvData], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.setAttribute("hidden", "");
    a.setAttribute("href", url);
    a.setAttribute("download", "inventory_export.csv");
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  const clearMoreFilters = () => {
    setMinPrice("");
    setMaxPrice("");
    setSupplierFilter("");
    setShowFilters(false);
    setPage(1);
  };

  const isAdmin = user?.role === "Admin";
  const totalPages = pagination.totalPages || 1;
  const currentPage = pagination.page || 1;
  const hasMoreFiltersActive = minPrice || maxPrice || supplierFilter;

  const getPageNumbers = () => {
    const pages = [];
    const start = Math.max(1, currentPage - 1);
    const end = Math.min(totalPages, start + 2);
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  };

  return (
    <Layout>
      <div style={{ padding: "32px", flex: 1 }}>
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            marginBottom: "24px",
          }}
        >
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: "1.75rem",
                fontWeight: 800,
                color: "var(--color-text)",
              }}
            >
              Inventory Management
            </h1>
            <p
              style={{
                margin: "4px 0 0",
                color: "var(--color-text-muted)",
                fontSize: "0.875rem",
              }}
            >
              Manage and track your enterprise stock levels across all
              locations.
            </p>
          </div>
          <div style={{ display: "flex", gap: "10px" }}>
            <input
              ref={importInput}
              type="file"
              accept=".csv,text/csv"
              hidden
              onChange={handleImport}
            />
            <button
              type="button"
              className="inventory-import-button"
              onClick={() => importDialog.current.showModal()}
              aria-haspopup="dialog"
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1M12 16V4m-4 4l4-4 4 4"
                />
              </svg>
              Import products
            </button>
            <button
              onClick={handleExport}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                padding: "9px 16px",
                border: "1px solid var(--color-border)",
                borderRadius: "8px",
                background: "var(--color-surface)",
                color: "var(--color-text-muted)",
                fontSize: "0.85rem",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              <svg
                width="14"
                height="14"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                />
              </svg>
              Export
            </button>
            <button
              onClick={() => {
                setEditingProduct(null);
                setIsModalOpen(true);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                padding: "9px 18px",
                border: "none",
                borderRadius: "8px",
                background: "var(--color-primary-solid)",
                color: "white",
                fontSize: "0.85rem",
                fontWeight: 600,
                cursor: "pointer",
                boxShadow: "0 4px 12px rgba(15,118,110,0.3)",
              }}
            >
              + Add Product
            </button>
          </div>
        </div>

        <StockTransaction onComplete={fetchProducts} />
        {/* Table Card */}
        <div
          style={{
            background: "var(--color-surface)",
            borderRadius: "12px",
            border: "1px solid var(--color-border)",
            overflow: "hidden",
          }}
        >
          {/* Filter Bar */}
          <div
            style={{
              padding: "16px 20px",
              borderBottom: "1px solid var(--color-border-subtle)",
              display: "flex",
              gap: "10px",
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <div
              style={{
                position: "relative",
                flex: 1,
                minWidth: "180px",
                maxWidth: "280px",
              }}
            >
              <svg
                style={{
                  position: "absolute",
                  left: "10px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--color-text-subtle)",
                }}
                width="14"
                height="14"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
              <input
                placeholder="Search name, SKU or brand..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: "100%",
                  padding: "8px 10px 8px 32px",
                  border: "1px solid var(--color-border)",
                  borderRadius: "8px",
                  fontSize: "0.85rem",
                  outline: "none",
                  boxSizing: "border-box",
                  background: "var(--color-surface-input)",
                  color: "var(--color-text)",
                }}
                onFocus={(e) =>
                  (e.target.style.borderColor = "var(--color-primary)")
                }
                onBlur={(e) =>
                  (e.target.style.borderColor = "var(--color-border)")
                }
              />
            </div>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              style={{
                padding: "8px 28px 8px 12px",
                border: "1px solid var(--color-border)",
                borderRadius: "8px",
                fontSize: "0.85rem",
                outline: "none",
                background: "var(--color-surface-input)",
                color: "var(--color-text)",
                cursor: "pointer",
                appearance: "none",
                WebkitAppearance: "none",
              }}
            >
              <option value="">All Categories</option>
              <option value="Electrical">Electrical</option>
              <option value="Furniture">Furniture</option>
              <option value="Accessories">Accessories</option>
            </select>
            <select
              value={stockFilter}
              onChange={(e) => {
                setStockFilter(e.target.value);
                setPage(1);
              }}
              style={{
                padding: "8px 28px 8px 12px",
                border: "1px solid var(--color-border)",
                borderRadius: "8px",
                fontSize: "0.85rem",
                outline: "none",
                background: "var(--color-surface-input)",
                color: "var(--color-text)",
                cursor: "pointer",
                appearance: "none",
                WebkitAppearance: "none",
              }}
            >
              <option value="">Stock Status</option>
              <option value="ok">In Stock</option>
              <option value="low">Low Stock</option>
              <option value="out">Out of Stock</option>
            </select>
            <div style={{ marginLeft: "auto", position: "relative" }}>
              <button
                onClick={() => setShowFilters(!showFilters)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "8px 14px",
                  border: "1px solid var(--color-border)",
                  borderRadius: "8px",
                  background: hasMoreFiltersActive
                    ? "var(--color-primary-soft)"
                    : "var(--color-surface)",
                  color: hasMoreFiltersActive
                    ? "var(--color-primary-text)"
                    : "var(--color-text-muted)",
                  fontSize: "0.82rem",
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                <svg
                  width="13"
                  height="13"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
                  />
                </svg>
                More Filters
              </button>

              {/* More Filters Dropdown */}
              {showFilters && (
                <div
                  style={{
                    position: "absolute",
                    right: 0,
                    top: "calc(100% + 8px)",
                    background: "var(--color-surface)",
                    border: "1px solid var(--color-border)",
                    borderRadius: "12px",
                    boxShadow: "0 12px 32px var(--color-shadow)",
                    padding: "20px",
                    width: "280px",
                    zIndex: 30,
                  }}
                >
                  <div style={{ marginBottom: "16px" }}>
                    <label
                      style={{
                        display: "block",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        color: "var(--color-text-muted)",
                        marginBottom: "8px",
                      }}
                    >
                      Price Range
                    </label>
                    <div style={{ display: "flex", gap: "10px" }}>
                      <input
                        type="number"
                        placeholder="Min"
                        value={minPrice}
                        onChange={(e) => {
                          setMinPrice(e.target.value);
                          setPage(1);
                        }}
                        style={{
                          width: "100%",
                          padding: "8px",
                          border: "1px solid var(--color-border)",
                          borderRadius: "6px",
                          fontSize: "0.85rem",
                          background: "var(--color-surface-input)",
                          color: "var(--color-text)",
                        }}
                      />
                      <input
                        type="number"
                        placeholder="Max"
                        value={maxPrice}
                        onChange={(e) => {
                          setMaxPrice(e.target.value);
                          setPage(1);
                        }}
                        style={{
                          width: "100%",
                          padding: "8px",
                          border: "1px solid var(--color-border)",
                          borderRadius: "6px",
                          fontSize: "0.85rem",
                          background: "var(--color-surface-input)",
                          color: "var(--color-text)",
                        }}
                      />
                    </div>
                  </div>
                  <div style={{ marginBottom: "20px" }}>
                    <label
                      style={{
                        display: "block",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        color: "var(--color-text-muted)",
                        marginBottom: "8px",
                      }}
                    >
                      Supplier
                    </label>
                    <input
                      type="text"
                      placeholder="Filter by supplier name..."
                      value={supplierFilter}
                      onChange={(e) => {
                        setSupplierFilter(e.target.value);
                        setPage(1);
                      }}
                      style={{
                        width: "100%",
                        padding: "8px",
                        border: "1px solid var(--color-border)",
                        borderRadius: "6px",
                        fontSize: "0.85rem",
                        background: "var(--color-surface-input)",
                        color: "var(--color-text)",
                      }}
                    />
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      gap: "10px",
                    }}
                  >
                    <button
                      onClick={clearMoreFilters}
                      style={{
                        padding: "6px 12px",
                        background: "none",
                        border: "none",
                        color: "var(--color-text-muted)",
                        fontSize: "0.8rem",
                        cursor: "pointer",
                        fontWeight: 500,
                      }}
                    >
                      Clear
                    </button>
                    <button
                      onClick={() => setShowFilters(false)}
                      style={{
                        padding: "6px 12px",
                        background: "var(--color-primary-solid)",
                        color: "white",
                        border: "none",
                        borderRadius: "6px",
                        fontSize: "0.8rem",
                        cursor: "pointer",
                        fontWeight: 500,
                      }}
                    >
                      Apply
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Error */}
          {error && (
            <div
              style={{
                padding: "12px 20px",
                background: "var(--color-danger-bg)",
                color: "var(--color-danger-text)",
                fontSize: "0.85rem",
              }}
            >
              {error}
            </div>
          )}

          {/* Table */}
          {loading ? (
            <div
              style={{
                padding: "60px",
                display: "flex",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  width: "36px",
                  height: "36px",
                  border: "3px solid var(--color-primary-soft)",
                  borderTop: "3px solid var(--color-primary)",
                  borderRadius: "50%",
                  animation: "spin 0.7s linear infinite",
                }}
              ></div>
              <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
            </div>
          ) : (
            <ProductTable
              products={products}
              onEdit={(p) => {
                setEditingProduct(p);
                setIsModalOpen(true);
              }}
              onDelete={handleDelete}
              isAdmin={isAdmin}
            />
          )}

          {/* Pagination */}
          {!loading && (
            <div
              style={{
                padding: "14px 20px",
                borderTop: "1px solid var(--color-border-subtle)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span
                style={{
                  fontSize: "0.82rem",
                  color: "var(--color-text-muted)",
                }}
              >
                Showing{" "}
                <strong style={{ color: "var(--color-text)" }}>
                  {products.length > 0 ? (currentPage - 1) * 10 + 1 : 0}
                </strong>{" "}
                to{" "}
                <strong style={{ color: "var(--color-text)" }}>
                  {products.length > 0
                    ? (currentPage - 1) * 10 + products.length
                    : 0}
                </strong>{" "}
                of{" "}
                <strong style={{ color: "var(--color-text)" }}>
                  {pagination.total}
                </strong>{" "}
                results
              </span>
              <div
                style={{ display: "flex", gap: "4px", alignItems: "center" }}
              >
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  style={{
                    width: "32px",
                    height: "32px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "1px solid var(--color-border)",
                    borderRadius: "6px",
                    background: "var(--color-surface)",
                    color: "var(--color-text-muted)",
                    opacity: currentPage <= 1 ? 0.4 : 1,
                    cursor: currentPage <= 1 ? "not-allowed" : "pointer",
                    fontSize: "0.85rem",
                  }}
                >
                  ‹
                </button>
                {getPageNumbers().map((n) => (
                  <button
                    key={n}
                    onClick={() => setPage(n)}
                    style={{
                      width: "32px",
                      height: "32px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      border:
                        n === currentPage
                          ? "none"
                          : "1px solid var(--color-border)",
                      borderRadius: "6px",
                      background:
                        n === currentPage
                          ? "var(--color-primary-solid)"
                          : "var(--color-surface)",
                      color:
                        n === currentPage ? "white" : "var(--color-text-muted)",
                      fontWeight: n === currentPage ? 700 : 400,
                      cursor: "pointer",
                      fontSize: "0.85rem",
                    }}
                  >
                    {n}
                  </button>
                ))}
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  style={{
                    width: "32px",
                    height: "32px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    border: "1px solid var(--color-border)",
                    borderRadius: "6px",
                    background: "var(--color-surface)",
                    color: "var(--color-text-muted)",
                    opacity: currentPage >= totalPages ? 0.4 : 1,
                    cursor:
                      currentPage >= totalPages ? "not-allowed" : "pointer",
                    fontSize: "0.85rem",
                  }}
                >
                  ›
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <dialog
        ref={importDialog}
        className="inventory-import-dialog"
        aria-labelledby="import-products-title"
        aria-describedby="import-products-description"
        onCancel={(event) => {
          if (importing) event.preventDefault();
        }}
      >
        <div className="inventory-import-heading">
          <h2 id="import-products-title">Import products</h2>
          <button
            type="button"
            className="inventory-import-close"
            aria-label="Close import products"
            disabled={importing}
            onClick={() => importDialog.current.close()}
          >
            ×
          </button>
        </div>
        <p id="import-products-description">
          Add products in bulk using a CSV file.
        </p>
        <div className="inventory-import-template">
          <h3>1. Download the template</h3>
          <p>
            Fill in your product details using the template’s column headings.
          </p>
          <a
            className="inventory-import-button"
            href="/products_template.csv"
            download
          >
            Download CSV template
          </a>
        </div>
        <div className="inventory-import-upload">
          <h3>2. Upload your products</h3>
          <p>Choose your completed CSV file to start importing.</p>
          <button
            type="button"
            className="inventory-import-button inventory-import-primary"
            disabled={importing}
            onClick={() => importInput.current.click()}
          >
            {importing ? "Importing..." : "Choose CSV file"}
          </button>
          <span role="status">
            {importing ? "Please wait while your products are imported." : ""}
          </span>
        </div>
      </dialog>

      {isModalOpen && (
        <ProductModal
          isOpen={isModalOpen}
          onClose={() => {
            setIsModalOpen(false);
            setEditingProduct(null);
          }}
          onSave={handleSave}
          product={editingProduct}
        />
      )}
    </Layout>
  );
};

export default Inventory;
