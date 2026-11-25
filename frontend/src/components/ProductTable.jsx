import { useEffect, useRef, useState } from "react";

const DOT_COLORS = {
  ok: "#22c55e",
  low: "#f97316",
  out: "#ef4444",
};

const ProductAvatar = ({ name, imageUrl }) => {
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt={name}
        style={{
          width: "36px",
          height: "36px",
          borderRadius: "8px",
          objectFit: "cover",
          flexShrink: 0,
          border: "1px solid var(--color-border)",
        }}
      />
    );
  }
  const colors = [
    "rgba(20,184,166,0.16)",
    "rgba(16,185,129,0.16)",
    "rgba(249,115,22,0.16)",
    "rgba(245,158,11,0.16)",
    "rgba(236,72,153,0.16)",
  ];
  const textColors = ["#14b8a6", "#10b981", "#f97316", "#f59e0b", "#ec4899"];
  const idx = name.charCodeAt(0) % colors.length;
  return (
    <div
      style={{
        width: "36px",
        height: "36px",
        borderRadius: "8px",
        background: colors[idx],
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 700,
        fontSize: "0.85rem",
        color: textColors[idx],
        flexShrink: 0,
      }}
    >
      {name[0].toUpperCase()}
    </div>
  );
};

const ActionMenu = ({ product, onEdit, onDelete, isAdmin }) => {
  const [position, setPosition] = useState(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!position) return;
    const dismiss = () => setPosition(null);
    const handlePointerDown = (event) => {
      if (
        !menuRef.current?.contains(event.target) &&
        !buttonRef.current?.contains(event.target)
      ) {
        dismiss();
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") dismiss();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [position]);

  const toggleMenu = () => {
    if (position) {
      setPosition(null);
      return;
    }
    const rect = buttonRef.current.getBoundingClientRect();
    const right = Math.max(12, window.innerWidth - rect.right);
    const openUpward = rect.bottom + 120 > window.innerHeight;
    setPosition(
      openUpward
        ? { bottom: window.innerHeight - rect.top + 4, right }
        : { top: rect.bottom + 4, right },
    );
  };

  return (
    <div style={{ position: "relative", display: "inline-block" }}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Actions for ${product.product_name}`}
        aria-haspopup="menu"
        aria-expanded={Boolean(position)}
        onClick={toggleMenu}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          color: "var(--color-text-subtle)",
          fontSize: "1.3rem",
          letterSpacing: "1px",
          padding: "4px 8px",
          borderRadius: "6px",
          lineHeight: 1,
        }}
        onMouseOver={(e) => {
          e.currentTarget.style.background = "var(--color-surface-hover)";
          e.currentTarget.style.color = "var(--color-text)";
        }}
        onMouseOut={(e) => {
          e.currentTarget.style.background = "none";
          e.currentTarget.style.color = "var(--color-text-subtle)";
        }}
      >
        ⋮
      </button>
      {position && (
        <div
          ref={menuRef}
          role="menu"
          style={{
            position: "fixed",
            ...position,
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
            borderRadius: "8px",
            boxShadow: "0 8px 24px var(--color-shadow)",
            zIndex: 60,
            minWidth: "145px",
            maxWidth: "calc(100vw - 24px)",
            padding: "4px",
          }}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setPosition(null);
              onEdit(product);
            }}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              width: "100%",
              padding: "8px 12px",
              border: "none",
              background: "none",
              textAlign: "left",
              fontSize: "0.85rem",
              color: "var(--color-text)",
              cursor: "pointer",
              borderRadius: "6px",
            }}
            onMouseOver={(e) =>
              (e.currentTarget.style.background = "var(--color-surface-hover)")
            }
            onMouseOut={(e) => (e.currentTarget.style.background = "none")}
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
                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
              />
            </svg>
            Edit Product
          </button>
          {isAdmin && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setPosition(null);
                onDelete(product.id);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                width: "100%",
                padding: "8px 12px",
                border: "none",
                background: "none",
                textAlign: "left",
                fontSize: "0.85rem",
                color: "var(--color-danger)",
                cursor: "pointer",
                borderRadius: "6px",
              }}
              onMouseOver={(e) =>
                (e.currentTarget.style.background = "var(--color-danger-bg)")
              }
              onMouseOut={(e) => (e.currentTarget.style.background = "none")}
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
                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                />
              </svg>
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
      <div style={{ padding: "60px 20px", textAlign: "center" }}>
        <svg
          width="48"
          height="48"
          style={{ color: "var(--color-border-strong)", margin: "0 auto 12px" }}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.5"
            d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
          />
        </svg>
        <p
          style={{
            color: "var(--color-text-muted)",
            fontWeight: 500,
            margin: 0,
          }}
        >
          No products found
        </p>
        <p
          style={{
            color: "var(--color-text-subtle)",
            fontSize: "0.82rem",
            marginTop: "4px",
          }}
        >
          Try adjusting your search or filters
        </p>
      </div>
    );
  }

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ borderBottom: "1px solid var(--color-border-subtle)" }}>
            <th style={{ width: "40px", padding: "12px 8px 12px 20px" }}>
              <input
                type="checkbox"
                style={{
                  accentColor: "var(--color-primary)",
                  width: "15px",
                  height: "15px",
                  cursor: "pointer",
                }}
              />
            </th>
            {[
              "Product",
              "SKU / Brand",
              "Category",
              "Stock Level",
              "Unit Price (RM)",
              "Supplier",
              "Last Restock Date",
              "Actions",
            ].map((h) => (
              <th
                key={h}
                style={{
                  padding: "12px 16px",
                  textAlign: "left",
                  fontSize: "0.78rem",
                  fontWeight: 600,
                  color: "var(--color-text-muted)",
                  letterSpacing: "0.03em",
                  whiteSpace: "nowrap",
                }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {products.map((product) => {
            const stock = Number(product.current_stock);
            const minStock = Number(product.minimum_stock);
            const dotColor =
              stock === 0
                ? DOT_COLORS.out
                : stock < minStock
                  ? DOT_COLORS.low
                  : DOT_COLORS.ok;
            const isLow = stock < minStock;

            return (
              <tr
                key={product.id}
                style={{
                  borderBottom: "1px solid var(--color-border-subtle)",
                  transition: "background 0.1s",
                }}
                onMouseOver={(e) =>
                  (e.currentTarget.style.background =
                    "var(--color-primary-tint)")
                }
                onMouseOut={(e) =>
                  (e.currentTarget.style.background = "transparent")
                }
              >
                {/* Checkbox */}
                <td style={{ padding: "14px 8px 14px 20px" }}>
                  <input
                    type="checkbox"
                    style={{
                      accentColor: "var(--color-primary)",
                      width: "15px",
                      height: "15px",
                      cursor: "pointer",
                    }}
                  />
                </td>
                {/* Product Name */}
                <td style={{ padding: "14px 16px" }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    <ProductAvatar
                      name={product.product_name}
                      imageUrl={product.image_url}
                    />
                    <span
                      style={{
                        fontWeight: 600,
                        fontSize: "0.875rem",
                        color: "var(--color-text)",
                      }}
                    >
                      {product.product_name}
                    </span>
                  </div>
                </td>
                {/* SKU / Brand */}
                <td style={{ padding: "14px 16px" }}>
                  <div
                    style={{
                      fontWeight: 500,
                      fontSize: "0.82rem",
                      color: "var(--color-text-secondary)",
                    }}
                  >
                    {product.sku}
                  </div>
                  <div
                    style={{
                      fontSize: "0.75rem",
                      color: "var(--color-primary)",
                      marginTop: "2px",
                    }}
                  >
                    {product.brand}
                  </div>
                </td>
                {/* Category */}
                <td
                  style={{
                    padding: "14px 16px",
                    fontSize: "0.875rem",
                    color: "var(--color-text-secondary)",
                  }}
                >
                  {product.category}
                </td>
                {/* Stock Level */}
                <td style={{ padding: "14px 16px", whiteSpace: "nowrap" }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                  >
                    <div
                      style={{
                        width: "8px",
                        height: "8px",
                        borderRadius: "50%",
                        background: dotColor,
                        flexShrink: 0,
                      }}
                    ></div>
                    <span
                      style={{
                        fontWeight: 600,
                        fontSize: "0.875rem",
                        color: isLow ? dotColor : "var(--color-text)",
                      }}
                    >
                      {stock} units
                    </span>
                    {
                      <span
                        style={{
                          fontSize: "0.72rem",
                          color: "var(--color-text-muted)",
                        }}
                      >
                        (Min: {minStock})
                      </span>
                    }
                  </div>
                </td>
                {/* Price */}
                <td
                  style={{
                    padding: "14px 16px",
                    fontWeight: 600,
                    fontSize: "0.875rem",
                    color: "var(--color-text)",
                    whiteSpace: "nowrap",
                  }}
                >
                  RM {Number(product.unit_price).toFixed(2)}
                </td>
                <td
                  style={{
                    padding: "14px 16px",
                    color: "var(--color-text-secondary)",
                  }}
                >
                  {product.supplier || "?"}
                </td>
                <td
                  style={{
                    padding: "14px 16px",
                    whiteSpace: "nowrap",
                    color: "var(--color-text-secondary)",
                  }}
                >
                  {product.last_restock_date?.split("T")[0] || "?"}
                </td>
                {/* Actions */}
                <td style={{ padding: "14px 16px" }}>
                  <ActionMenu
                    product={product}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    isAdmin={isAdmin}
                  />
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
