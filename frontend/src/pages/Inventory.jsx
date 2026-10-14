import { useState, useEffect, useContext, useCallback, useRef } from 'react';
import axios from 'axios';
import { AuthContext } from '../context/AuthContext';
import Layout from '../components/Layout';
import ProductTable from '../components/ProductTable';
import ProductModal from '../components/ProductModal';

const Inventory = () => {
  const { token, user } = useContext(AuthContext);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [stockFilter, setStockFilter] = useState('');
  
  // More Filters state
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1, limit: 10, page: 1 });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);

  const requestId = useRef(0);
  const fetchProducts = useCallback(async () => {
    const id = ++requestId.current;
    try {
      setLoading(true);
      setError('');
      const res = await axios.get('http://localhost:5000/api/products', {
        headers: { Authorization: `Bearer ${token}` },
        params: { search, category, minPrice, maxPrice, supplierFilter, stockFilter, page, limit: 10 }
      });
      if (id !== requestId.current) return;
      setProducts(res.data.data || []);
      if (page > Math.max(1, res.data.pagination.totalPages)) setPage(Math.max(1, res.data.pagination.totalPages));
      setPagination(res.data.pagination);
    } catch (err) {
      if (id !== requestId.current) return;
      setProducts([]);
      setError(err.response?.data?.message || 'Failed to load products.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [search, category, stockFilter, minPrice, maxPrice, supplierFilter, page, token]);

  useEffect(() => { 
    if (!token) return;
    const timer = setTimeout(() => { fetchProducts(); }, 150);
    return () => { clearTimeout(timer); requestId.current += 1; };
  }, [token, fetchProducts]);

  const handleSave = async (formData) => {
    try {
      if (editingProduct) {
        await axios.put(`http://localhost:5000/api/products/${editingProduct.id}`, formData, { headers: { Authorization: `Bearer ${token}` } });
      } else {
        await axios.post('http://localhost:5000/api/products', formData, { headers: { Authorization: `Bearer ${token}` } });
      }
      setIsModalOpen(false);
      setEditingProduct(null);
      fetchProducts();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to save product.');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Permanently delete this product?')) return;
    try {
      await axios.delete(`http://localhost:5000/api/products/${id}`, { headers: { Authorization: `Bearer ${token}` } });
      fetchProducts();
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to delete.');
    }
  };

  const handleExport = () => {
    if (products.length === 0) {
      alert("No products to export.");
      return;
    }
    const headers = ['ID', 'Product Name', 'Brand', 'Category', 'Price', 'Supplier', 'Current Stock', 'Minimum Stock', 'Last Restock Date'];
    const csvRows = [];
    csvRows.push(headers.join(','));

    for (const p of products) {
      const row = [
        p.id,
        p.product_name,
        p.brand,
        p.category,
        p.unit_price,
        p.supplier || '',
        p.current_stock,
        p.minimum_stock,
        p.last_restock_date || ''
      ];
      csvRows.push(row.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(','));
    }

    const csvData = csvRows.join('\n');
    const blob = new Blob([csvData], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.setAttribute('hidden', '');
    a.setAttribute('href', url);
    a.setAttribute('download', 'inventory_export.csv');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  const clearMoreFilters = () => {
    setMinPrice('');
    setMaxPrice('');
    setSupplierFilter('');
    setShowFilters(false);
    setPage(1);
  };

  const isAdmin = user?.role === 'Admin';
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
      <div style={{ padding: '32px', flex: 1 }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 800, color: '#1a1a2e' }}>Inventory Management</h1>
            <p style={{ margin: '4px 0 0', color: '#8d9ab5', fontSize: '0.875rem' }}>
              Manage and track your enterprise stock levels across all locations.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button onClick={handleExport} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 16px', border: '1px solid #e8eaf0', borderRadius: '8px', background: 'white', color: '#5a6480', fontSize: '0.85rem', fontWeight: 500, cursor: 'pointer' }}>
              <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
              Export
            </button>
            <button
              onClick={() => { setEditingProduct(null); setIsModalOpen(true); }}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 18px', border: 'none', borderRadius: '8px', background: '#4361ee', color: 'white', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', boxShadow: '0 4px 12px rgba(67,97,238,0.3)' }}
            >
              + Add Product
            </button>
          </div>
        </div>

        {/* Table Card */}
        <div style={{ background: 'white', borderRadius: '12px', border: '1px solid #e8eaf0', overflow: 'hidden' }}>
          {/* Filter Bar */}
          <div style={{ padding: '16px 20px', borderBottom: '1px solid #f0f0f8', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', flex: 1, minWidth: '180px', maxWidth: '280px' }}>
              <svg style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#b0bac9' }} width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
              <input
                placeholder="Search inventory..."
                value={search}
                onChange={e => { setSearch(e.target.value); setPage(1); }}
                style={{ width: '100%', padding: '8px 10px 8px 32px', border: '1px solid #e8eaf0', borderRadius: '8px', fontSize: '0.85rem', outline: 'none', boxSizing: 'border-box', background: '#f8f9fc', color: '#1a1a2e' }}
                onFocus={e => e.target.style.borderColor = '#4361ee'}
                onBlur={e => e.target.style.borderColor = '#e8eaf0'}
              />
            </div>
            <select
              value={category}
              onChange={e => { setCategory(e.target.value); setPage(1); }}
              style={{ padding: '8px 28px 8px 12px', border: '1px solid #e8eaf0', borderRadius: '8px', fontSize: '0.85rem', outline: 'none', background: '#f8f9fc', color: '#5a6480', cursor: 'pointer', appearance: 'none', WebkitAppearance: 'none' }}
            >
              <option value="">All Categories</option>
              <option value="Electrical">Electrical</option>
              <option value="Furniture">Furniture</option>
              <option value="Accessories">Accessories</option>
            </select>
            <select
              value={stockFilter}
              onChange={e => { setStockFilter(e.target.value); setPage(1); }}
              style={{ padding: '8px 28px 8px 12px', border: '1px solid #e8eaf0', borderRadius: '8px', fontSize: '0.85rem', outline: 'none', background: '#f8f9fc', color: '#5a6480', cursor: 'pointer', appearance: 'none', WebkitAppearance: 'none' }}
            >
              <option value="">Stock Status</option>
              <option value="ok">In Stock</option>
              <option value="low">Low Stock</option>
              <option value="out">Out of Stock</option>
            </select>
            <div style={{ marginLeft: 'auto', position: 'relative' }}>
              <button 
                onClick={() => setShowFilters(!showFilters)}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 14px', border: '1px solid #e8eaf0', borderRadius: '8px', background: hasMoreFiltersActive ? '#eef0fd' : 'white', color: hasMoreFiltersActive ? '#4361ee' : '#5a6480', fontSize: '0.82rem', fontWeight: 500, cursor: 'pointer' }}
              >
                <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"/></svg>
                More Filters
              </button>
              
              {/* More Filters Dropdown */}
              {showFilters && (
                <div style={{ position: 'absolute', right: 0, top: 'calc(100% + 8px)', background: 'white', border: '1px solid #e8eaf0', borderRadius: '12px', boxShadow: '0 12px 32px rgba(0,0,0,0.1)', padding: '20px', width: '280px', zIndex: 30 }}>
                  <div style={{ marginBottom: '16px' }}>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#5a6480', marginBottom: '8px' }}>Price Range</label>
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <input type="number" placeholder="Min" value={minPrice} onChange={e => { setMinPrice(e.target.value); setPage(1); }} style={{ width: '100%', padding: '8px', border: '1px solid #e8eaf0', borderRadius: '6px', fontSize: '0.85rem' }} />
                      <input type="number" placeholder="Max" value={maxPrice} onChange={e => { setMaxPrice(e.target.value); setPage(1); }} style={{ width: '100%', padding: '8px', border: '1px solid #e8eaf0', borderRadius: '6px', fontSize: '0.85rem' }} />
                    </div>
                  </div>
                  <div style={{ marginBottom: '20px' }}>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#5a6480', marginBottom: '8px' }}>Supplier</label>
                    <input type="text" placeholder="Filter by supplier name..." value={supplierFilter} onChange={e => { setSupplierFilter(e.target.value); setPage(1); }} style={{ width: '100%', padding: '8px', border: '1px solid #e8eaf0', borderRadius: '6px', fontSize: '0.85rem' }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                    <button onClick={clearMoreFilters} style={{ padding: '6px 12px', background: 'none', border: 'none', color: '#8d9ab5', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 500 }}>Clear</button>
                    <button onClick={() => setShowFilters(false)} style={{ padding: '6px 12px', background: '#4361ee', color: 'white', border: 'none', borderRadius: '6px', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 500 }}>Apply</button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Error */}
          {error && (
            <div style={{ padding: '12px 20px', background: '#fee2e2', color: '#991b1b', fontSize: '0.85rem' }}>{error}</div>
          )}

          {/* Table */}
          {loading ? (
            <div style={{ padding: '60px', display: 'flex', justifyContent: 'center' }}>
              <div style={{ width: '36px', height: '36px', border: '3px solid #eef0fd', borderTop: '3px solid #4361ee', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }}></div>
              <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
            </div>
          ) : (
            <ProductTable
              products={products}
              onEdit={p => { setEditingProduct(p); setIsModalOpen(true); }}
              onDelete={handleDelete}
              isAdmin={isAdmin}
            />
          )}

          {/* Pagination */}
          {!loading && (
            <div style={{ padding: '14px 20px', borderTop: '1px solid #f0f0f8', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.82rem', color: '#8d9ab5' }}>
                Showing <strong style={{ color: '#1a1a2e' }}>{products.length > 0 ? ((currentPage - 1) * 10) + 1 : 0}</strong> to{' '}
                <strong style={{ color: '#1a1a2e' }}>{products.length > 0 ? ((currentPage - 1) * 10) + products.length : 0}</strong> of{' '}
                <strong style={{ color: '#1a1a2e' }}>{pagination.total}</strong> results
              </span>
              <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  style={{ width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #e8eaf0', borderRadius: '6px', background: 'white', color: currentPage <= 1 ? '#d1d5db' : '#5a6480', cursor: currentPage <= 1 ? 'not-allowed' : 'pointer', fontSize: '0.85rem' }}
                >‹</button>
                {getPageNumbers().map(n => (
                  <button key={n} onClick={() => setPage(n)}
                    style={{ width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: n === currentPage ? 'none' : '1px solid #e8eaf0', borderRadius: '6px', background: n === currentPage ? '#4361ee' : 'white', color: n === currentPage ? 'white' : '#5a6480', fontWeight: n === currentPage ? 700 : 400, cursor: 'pointer', fontSize: '0.85rem' }}
                  >{n}</button>
                ))}
                <button
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  style={{ width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #e8eaf0', borderRadius: '6px', background: 'white', color: currentPage >= totalPages ? '#d1d5db' : '#5a6480', cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer', fontSize: '0.85rem' }}
                >›</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {isModalOpen && <ProductModal
        isOpen={isModalOpen}
        onClose={() => { setIsModalOpen(false); setEditingProduct(null); }}
        onSave={handleSave}
        product={editingProduct}
      />}
    </Layout>
  );
};

export default Inventory;
