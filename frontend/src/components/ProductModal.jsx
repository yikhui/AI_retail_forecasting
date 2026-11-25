import { useState } from "react";

const CATEGORIES = ["Electrical", "Furniture", "Accessories"];

const Field = ({ label, required, children }) => (
  <div>
    <label
      style={{
        display: "block",
        fontSize: "0.8rem",
        fontWeight: 600,
        color: "var(--color-text-secondary)",
        marginBottom: "6px",
      }}
    >
      {label}{" "}
      {required && <span style={{ color: "var(--color-danger)" }}>*</span>}
    </label>
    {children}
  </div>
);

const inputStyle = {
  display: "block",
  width: "100%",
  padding: "9px 12px",
  border: "1.5px solid var(--color-border)",
  borderRadius: "10px",
  fontSize: "0.875rem",
  outline: "none",
  background: "var(--color-surface-input)",
  color: "var(--color-text)",
  boxSizing: "border-box",
  transition: "border-color 0.15s",
  fontFamily: "inherit",
};

const ProductModal = ({ isOpen, onClose, onSave, product }) => {
  const [formData, setFormData] = useState({
    sku: product?.sku || "",
    product_name: product?.product_name || "",
    brand: product?.brand || "",
    category: product?.category?.trim() || "",
    unit_price: product?.unit_price ?? "",
    current_stock: product?.current_stock ?? 0,
    minimum_stock: product?.minimum_stock ?? 10,
    supplier: product?.supplier || "",
    last_restock_date: product?.last_restock_date?.split("T")[0] || "",
  });
  const [imageFile, setImageFile] = useState(null);
  const [saving, setSaving] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    const fd = new FormData();
    Object.keys(formData).forEach((key) => {
      fd.append(key, formData[key]);
    });
    if (imageFile) {
      fd.append("image", imageFile);
    }
    try {
      await onSave(fd);
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      {/* Backdrop */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "var(--color-backdrop)",
          backdropFilter: "blur(4px)",
        }}
        onClick={onClose}
      />

      {/* Modal Panel */}
      <div
        style={{
          position: "relative",
          zIndex: 10,
          background: "var(--color-surface)",
          borderRadius: "20px",
          border: "1px solid var(--color-border)",
          width: "100%",
          maxWidth: "640px",
          maxHeight: "90vh",
          overflowY: "auto",
          boxShadow: "0 25px 80px var(--color-shadow-strong)",
          animation: "modalIn 0.2s ease-out",
        }}
      >
        <style>{`@keyframes modalIn { from { opacity: 0; transform: scale(0.96) translateY(10px); } to { opacity: 1; transform: scale(1) translateY(0); } }`}</style>

        {/* Modal Header */}
        <div
          style={{
            padding: "24px 28px 20px",
            borderBottom: "1px solid var(--color-border-subtle)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div>
            <h2
              style={{
                margin: 0,
                fontSize: "1.25rem",
                fontWeight: 700,
                color: "var(--color-text)",
              }}
            >
              {product ? "Edit Product" : "Add New Product"}
            </h2>
            <p
              style={{
                margin: "4px 0 0",
                fontSize: "0.8rem",
                color: "var(--color-text-muted)",
              }}
            >
              {product
                ? `Editing: ${product.product_name}`
                : "Fill in the product details below"}
            </p>
          </div>
          <button
            onClick={onClose}
            style={{
              border: "none",
              background: "var(--color-surface-subtle)",
              borderRadius: "8px",
              width: "32px",
              height: "32px",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--color-text-muted)",
              fontSize: "1rem",
            }}
          >
            ✕
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit}>
          <div
            style={{
              padding: "24px 28px",
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "20px",
            }}
          >
            <div style={{ gridColumn: "1 / -1" }}>
              <Field label="Product Name" required>
                <input
                  name="product_name"
                  required
                  value={formData.product_name}
                  onChange={handleChange}
                  style={inputStyle}
                  placeholder="e.g. LG 55 Inch Smart TV"
                  onFocus={(e) =>
                    (e.target.style.borderColor = "var(--color-primary)")
                  }
                  onBlur={(e) =>
                    (e.target.style.borderColor = "var(--color-border)")
                  }
                />
              </Field>
            </div>
            <Field label="SKU" required>
              <input
                name="sku"
                value={formData.sku}
                onChange={handleChange}
                required
                maxLength={64}
                pattern="[A-Za-z0-9][A-Za-z0-9._-]{0,63}"
                style={inputStyle}
                placeholder="e.g. ACME-TV-55"
                onFocus={(e) =>
                  (e.target.style.borderColor = "var(--color-primary)")
                }
                onBlur={(e) =>
                  (e.target.style.borderColor = "var(--color-border)")
                }
              />
            </Field>
            <Field label="Brand" required>
              <input
                name="brand"
                required
                value={formData.brand}
                onChange={handleChange}
                style={inputStyle}
                placeholder="e.g. LG"
                onFocus={(e) =>
                  (e.target.style.borderColor = "var(--color-primary)")
                }
                onBlur={(e) =>
                  (e.target.style.borderColor = "var(--color-border)")
                }
              />
            </Field>
            <Field label="Category" required>
              <select
                name="category"
                required
                value={formData.category}
                onChange={handleChange}
                style={inputStyle}
                onFocus={(e) =>
                  (e.target.style.borderColor = "var(--color-primary)")
                }
                onBlur={(e) =>
                  (e.target.style.borderColor = "var(--color-border)")
                }
              >
                <option value="">Select a category</option>
                {[
                  ...new Set(
                    [...CATEGORIES, product?.category?.trim()].filter(Boolean),
                  ),
                ].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Unit Price (RM)" required>
              <input
                type="number"
                step="0.01"
                min="0"
                name="unit_price"
                required
                value={formData.unit_price}
                onChange={handleChange}
                style={inputStyle}
                placeholder="0.00"
                onFocus={(e) =>
                  (e.target.style.borderColor = "var(--color-primary)")
                }
                onBlur={(e) =>
                  (e.target.style.borderColor = "var(--color-border)")
                }
              />
            </Field>
            <Field label="Current Stock">
              <input
                type="number"
                min="0"
                step="1"
                required
                name="current_stock"
                value={formData.current_stock}
                onChange={handleChange}
                style={inputStyle}
                onFocus={(e) =>
                  (e.target.style.borderColor = "var(--color-primary)")
                }
                onBlur={(e) =>
                  (e.target.style.borderColor = "var(--color-border)")
                }
              />
            </Field>
            <Field label="Minimum Stock">
              <input
                type="number"
                min="0"
                step="1"
                required
                name="minimum_stock"
                value={formData.minimum_stock}
                onChange={handleChange}
                style={inputStyle}
                onFocus={(e) =>
                  (e.target.style.borderColor = "var(--color-primary)")
                }
                onBlur={(e) =>
                  (e.target.style.borderColor = "var(--color-border)")
                }
              />
            </Field>
            {/* Row 4 */}
            <div
              style={{
                gridColumn: "1 / -1",
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "20px",
              }}
            >
              <Field label="Supplier">
                <input
                  name="supplier"
                  type="text"
                  value={formData.supplier}
                  onChange={handleChange}
                  placeholder="e.g. Acme Corp"
                  style={inputStyle}
                  onFocus={(e) =>
                    (e.target.style.borderColor = "var(--color-primary)")
                  }
                  onBlur={(e) =>
                    (e.target.style.borderColor = "var(--color-border)")
                  }
                />
              </Field>
              <Field label="Last Restock Date">
                <input
                  name="last_restock_date"
                  type="date"
                  value={formData.last_restock_date}
                  onChange={handleChange}
                  style={inputStyle}
                  onFocus={(e) =>
                    (e.target.style.borderColor = "var(--color-primary)")
                  }
                  onBlur={(e) =>
                    (e.target.style.borderColor = "var(--color-border)")
                  }
                />
              </Field>
            </div>

            {/* Row 5 */}
            <div style={{ gridColumn: "1 / -1" }}>
              <Field label="Product Image File">
                <input
                  name="image"
                  type="file"
                  accept="image/*"
                  onChange={(e) => setImageFile(e.target.files[0])}
                  style={inputStyle}
                  onFocus={(e) =>
                    (e.target.style.borderColor = "var(--color-primary)")
                  }
                  onBlur={(e) =>
                    (e.target.style.borderColor = "var(--color-border)")
                  }
                />
                {product?.image_url && !imageFile && (
                  <p
                    style={{
                      marginTop: "8px",
                      fontSize: "0.8rem",
                      color: "var(--color-text-muted)",
                    }}
                  >
                    Current image:{" "}
                    <a
                      href={product.image_url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "var(--color-primary)" }}
                    >
                      View
                    </a>
                  </p>
                )}
              </Field>
            </div>
          </div>

          {/* Footer */}
          <div
            style={{
              padding: "16px 28px 24px",
              display: "flex",
              gap: "12px",
              justifyContent: "flex-end",
              borderTop: "1px solid var(--color-border-subtle)",
            }}
          >
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: "10px 20px",
                borderRadius: "10px",
                border: "1.5px solid var(--color-border)",
                background: "var(--color-surface)",
                color: "var(--color-text-secondary)",
                fontWeight: 600,
                fontSize: "0.875rem",
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              style={{
                padding: "10px 24px",
                borderRadius: "10px",
                border: "none",
                background: saving
                  ? "#527d79"
                  : "linear-gradient(135deg, #0f766e, #115e59)",
                color: "white",
                fontWeight: 700,
                fontSize: "0.875rem",
                cursor: saving ? "not-allowed" : "pointer",
                boxShadow: saving ? "none" : "0 4px 12px rgba(15,118,110,0.4)",
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              {saving ? (
                <>
                  <div
                    style={{
                      width: "16px",
                      height: "16px",
                      border: "2px solid rgba(255,255,255,0.3)",
                      borderTop: "2px solid white",
                      borderRadius: "50%",
                      animation: "spin 0.8s linear infinite",
                    }}
                  ></div>
                  Saving...
                </>
              ) : product ? (
                "Save Changes"
              ) : (
                "Add Product"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ProductModal;
