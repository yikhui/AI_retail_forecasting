import { useState } from 'react';

const DOT_COLORS = {
  ok: '#22c55e',
  low: '#f97316',
  out: '#ef4444',
};

const ProductAvatar = ({ name, imageUrl }) => {
  if (imageUrl) {
    return (
      <img src={imageUrl} alt={name} style={{ width: '36px', height: '36px', borderRadius: '8px', objectFit: 'cover', flexShrink: 0, border: '1px solid #e8eaf0' }} />
    );
  }
  const colors = ['#eef0fd', '#ecfdf5', '#fff7ed', '#fef3c7', '#fce7f3'];
  const textColors = ['#4361ee', '#10b981', '#f97316', '#f59e0b', '#ec4899'];
  const idx = name.charCodeAt(0) % colors.length;
  return (
    <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: colors[idx], display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.85rem', color: textColors[idx], flexShrink: 0 }}>
      {name[0].toUpperCase()}
    </div>
  );
};

const ActionMenu = ({ product, onEdit, onDelete, isAdmin }) => {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(v => !v)}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#b0bac9', fontSize: '1.3rem', letterSpacing: '1px', padding: '4px 8px', borderRadius: '6px', lineHeight: 1 }}
        onMouseOver={e => { e.currentTarget.style.background = '#f5f5f9'; e.currentTarget.style.color = '#5a6480'; }}
        onMouseOut={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = '#b0bac9'; }}
      >⋮</button>
      {open && (
        <div
          style={{ position: 'absolute', right: 0, top: '100%', background: 'white', border: '1px solid #e8eaf0', borderRadius: '8px', boxShadow: '0 8px 24px rgba(0,0,0,0.1)', zIndex: 50, minWidth: '130px', padding: '4px' }}
          onMouseLeave={() => setOpen(false)}
        >
          <button
            onClick={() => { setOpen(false); onEdit(product); }}
            style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '8px 12px', border: 'none', background: 'none', textAlign: 'left', fontSize: '0.85rem', color: '#374151', cursor: 'pointer', borderRadius: '6px' }}
            onMouseOver={e => e.currentTarget.style.background = '#f5f5f9'}
            onMouseOut={e => e.currentTarget.style.background = 'none'}
          >
            <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
            Edit Product
          </button>
          {isAdmin && (
            <button
              onClick={() => { setOpen(false); onDelete(product.id); }}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '8px 12px', border: 'none', background: 'none', textAlign: 'left', fontSize: '0.85rem', color: '#ef4444', cursor: 'pointer', borderRadius: '6px' }}
              onMouseOver={e => e.currentTarget.style.background = '#fee2e2'}
              onMouseOut={e => e.currentTarget.style.background = 'none'}
            >
              <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
              Delete
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const ProductTable = ({ products, onEdit, onDelete, isAdmin }) => {
  if (products.length === 0) {
    return (
      <div style={{ padding: '60px 20px', textAlign: 'center' }}>
        <svg width="48" height="48" style={{ color: '#e5e7eb', margin: '0 auto 12px' }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/></svg>
        <p style={{ color: '#9ca3af', fontWeight: 500, margin: 0 }}>No products found</p>
        <p style={{ color: '#d1d5db', fontSize: '0.82rem', marginTop: '4px' }}>Try adjusting your search or filters</p>
      </div>
    );
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ borderBottom: '1px solid #f0f0f8' }}>
            <th style={{ width: '40px', padding: '12px 8px 12px 20px' }}>
              <input type="checkbox" style={{ accentColor: '#4361ee', width: '15px', height: '15px', cursor: 'pointer' }} />
            </th>
            {['Product', 'Product ID / Brand', 'Category', 'Stock Level', 'Unit Price (RM)', 'Supplier', 'Last Restock Date', 'Actions'].map(h => (
              <th key={h} style={{ padding: '12px 16px', textAlign: 'left', fontSize: '0.78rem', fontWeight: 600, color: '#8d9ab5', letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {products.map((product) => {
            const stock = Number(product.current_stock);
            const minStock = Number(product.minimum_stock);
            const dotColor = stock === 0 ? DOT_COLORS.out : stock < minStock ? DOT_COLORS.low : DOT_COLORS.ok;
            const isLow = stock < minStock;

            return (
              <tr key={product.id} style={{ borderBottom: '1px solid #f8f8fc', transition: 'background 0.1s' }}
                onMouseOver={e => e.currentTarget.style.background = '#fafbff'}
                onMouseOut={e => e.currentTarget.style.background = 'white'}
              >
                {/* Checkbox */}
                <td style={{ padding: '14px 8px 14px 20px' }}>
                  <input type="checkbox" style={{ accentColor: '#4361ee', width: '15px', height: '15px', cursor: 'pointer' }} />
                </td>
                {/* Product Name */}
                <td style={{ padding: '14px 16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <ProductAvatar name={product.product_name} imageUrl={product.image_url} />
                    <span style={{ fontWeight: 600, fontSize: '0.875rem', color: '#1a1a2e' }}>{product.product_name}</span>
                  </div>
                </td>
                {/* SKU / Brand */}
                <td style={{ padding: '14px 16px' }}>
                  <div style={{ fontWeight: 500, fontSize: '0.82rem', color: '#374151' }}>{product.id}</div>
                  <div style={{ fontSize: '0.75rem', color: '#4361ee', marginTop: '2px' }}>{product.brand}</div>
                </td>
                {/* Category */}
                <td style={{ padding: '14px 16px', fontSize: '0.875rem', color: '#374151' }}>{product.category}</td>
                {/* Stock Level */}
                <td style={{ padding: '14px 16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: dotColor, flexShrink: 0 }}></div>
                    <span style={{ fontWeight: 600, fontSize: '0.875rem', color: isLow ? dotColor : '#1a1a2e' }}>{stock} units</span>
                    {(
                      <span style={{ fontSize: '0.72rem', color: '#b0bac9' }}>(Min: {minStock})</span>
                    )}
                  </div>
                </td>
                {/* Price */}
                <td style={{ padding: '14px 16px', fontWeight: 600, fontSize: '0.875rem', color: '#1a1a2e' }}>
                  RM {Number(product.unit_price).toFixed(2)}
                </td>
                <td style={{ padding: '14px 16px' }}>{product.supplier || '?'}</td>
                <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>{product.last_restock_date?.split('T')[0] || '?'}</td>
                {/* Actions */}
                <td style={{ padding: '14px 16px' }}>
                  <ActionMenu product={product} onEdit={onEdit} onDelete={onDelete} isAdmin={isAdmin} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default ProductTable;
