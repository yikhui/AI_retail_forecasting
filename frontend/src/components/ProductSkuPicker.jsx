import { useContext, useEffect, useId, useRef, useState } from "react";
import axios from "axios";
import { AuthContext } from "../context/AuthContext";

export default function ProductSkuPicker({ selected, onSelect, disabled }) {
  const { token } = useContext(AuthContext);
  const id = useId();
  const root = useRef(null);
  const input = useRef(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const search = query === selected?.sku ? "" : query.trim();

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      axios
        .get("http://localhost:5000/api/products", {
          headers: { Authorization: `Bearer ${token}` },
          params: { search, limit: 20 },
          signal: controller.signal,
        })
        .then(({ data }) => {
          setOptions(data.data);
          setLoading(false);
          setError("");
        })
        .catch((err) => {
          if (!axios.isCancel(err)) {
            setOptions([]);
            setLoading(false);
            setError(
              "Unable to load products. Close and reopen the list to retry.",
            );
          }
        });
    }, 160);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [token, open, search]);

  useEffect(() => {
    const close = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  useEffect(() => {
    if (open && options[active])
      document
        .getElementById(`${id}-${options[active].id}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, open, options, id]);

  function showOptions() {
    setOpen(true);
    setLoading(true);
    setOptions([]);
    setError("");
    setActive(0);
  }
  function choose(item) {
    onSelect(item);
    setQuery(item.sku);
    setOpen(false);
  }
  function keyDown(event) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) showOptions();
      else
        setActive((value) =>
          Math.max(
            0,
            Math.min(
              options.length - 1,
              value + (event.key === "ArrowDown" ? 1 : -1),
            ),
          ),
        );
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      if (options[active]) choose(options[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "Tab") setOpen(false);
  }

  return (
    <div className="sku-picker" ref={root}>
      <label htmlFor={id}>Product</label>
      <div className="sku-picker-input">
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 4.5 4.5" />
        </svg>
        <input
          id={id}
          ref={input}
          role="combobox"
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          aria-expanded={open}
          aria-controls={`${id}-options`}
          aria-activedescendant={
            open && options[active] ? `${id}-${options[active].id}` : undefined
          }
          placeholder="Search SKU or product name"
          value={query}
          onFocus={() => {
            if (!open) showOptions();
          }}
          onKeyDown={keyDown}
          onChange={(event) => {
            setQuery(event.target.value);
            onSelect(null);
            setLoading(true);
            setOptions([]);
            setError("");
            setOpen(true);
            setActive(0);
          }}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={open ? "Close product list" : "Show existing products"}
          tabIndex={-1}
          onClick={() => {
            if (open) setOpen(false);
            else showOptions();
            input.current.focus();
          }}
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>
      {open && (
        <div className="sku-picker-menu">
          <div className="sku-picker-caption">
            Existing products <span>Search to narrow the list</span>
          </div>
          {loading && <p role="status">Loading products…</p>}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && !options.length && (
            <p role="status">
              No matching products. Try another SKU or name, or add the product
              to Inventory first.
            </p>
          )}
          <ul
            id={`${id}-options`}
            role="listbox"
            aria-label="Existing products"
            aria-busy={loading}
          >
            {options.map((item, index) => (
              <li
                id={`${id}-${item.id}`}
                role="option"
                aria-selected={selected?.id === item.id}
                key={item.id}
                className={active === index ? "is-active" : ""}
                onPointerDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(item)}
              >
                <div>
                  <strong>{item.product_name}</strong>
                  <span>{item.sku}</span>
                </div>
                <span className="sku-picker-stock">
                  {Number(item.current_stock || 0).toLocaleString()}{" "}
                  <small>in stock</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
