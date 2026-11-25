const number = (value) =>
  Number(value || 0).toLocaleString("en-MY", { maximumFractionDigits: 2 });

export default function ReorderRecommendations({
  rows,
  refreshing,
  updatedAt,
  error,
  onRefresh,
}) {
  const needsStock = rows.filter(
    (row) => row.coverage_complete && row.recommended_reorder > 0,
  ).length;
  const incomplete = rows.filter((row) => !row.coverage_complete).length;
  return (
    <section
      className="forecast-panel reorder-panel"
      aria-labelledby="reorder-title"
      aria-busy={refreshing}
    >
      <header className="reorder-heading">
        <div>
          <h2 id="reorder-title">Current reorder recommendations</h2>
          <p>Plan replenishment from saved demand and stock on hand.</p>
        </div>
        <button
          className="reorder-refresh"
          type="button"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <svg
            aria-hidden="true"
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M20 7v5h-5M4 17v-5h5" />
            <path d="M6.1 7a7 7 0 0 1 11.6-2L20 8M4 16l2.3 3A7 7 0 0 0 17.9 17" />
          </svg>
          {refreshing ? "Refreshing…" : "Refresh stock"}
        </button>
      </header>
      <div className="reorder-overview">
        <span>
          {rows.length ? (
            <>
              <strong>{needsStock}</strong>{" "}
              {needsStock === 1 ? "product needs" : "products need"}{" "}
              replenishment
              {incomplete > 0 &&
                ` · ${incomplete} ${incomplete === 1 ? "requires" : "require"} a new forecast`}
            </>
          ) : (
            "Recommendations update with your stock levels"
          )}
        </span>
        <span>
          {updatedAt
            ? `Updated ${new Date(updatedAt).toLocaleTimeString("en-MY", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" })} MYT`
            : "Refreshes every 30 seconds"}
        </span>
      </div>
      {error && (
        <p className="forecast-error" role="alert">
          {error}
        </p>
      )}
      {refreshing && !rows.length ? (
        <p className="reorder-empty" role="status">
          Loading current stock and recommendations…
        </p>
      ) : !rows.length ? (
        <div className="reorder-empty">
          <h3>No saved demand forecast yet</h3>
          <p>
            Generate and save a forecast above to see the stock needed for each
            product.
          </p>
        </div>
      ) : (
        <table className="reorder-table">
          <caption className="sr-only">
            Current stock, remaining forecast demand and advisory reorder
            quantities
          </caption>
          <thead>
            <tr>
              <th>Product</th>
              <th>Status</th>
              <th>On hand</th>
              <th>Forecast demand</th>
              <th>Suggested reorder</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const status = !row.coverage_complete
                ? "incomplete"
                : row.recommended_reorder > 0
                  ? "needed"
                  : "covered";
              return (
                <tr key={row.product_id}>
                  <th scope="row" className="reorder-product">
                    <strong>{row.name}</strong>
                    <span>{row.sku}</span>
                  </th>
                  <td data-label="Status">
                    <span className={`reorder-status reorder-status-${status}`}>
                      {status === "incomplete"
                        ? "Update forecast"
                        : status === "needed"
                          ? "Reorder needed"
                          : "Stock covered"}
                    </span>
                  </td>
                  <td data-label="On hand">
                    {number(row.current_stock)} <small>units</small>
                  </td>
                  <td data-label="Forecast demand">
                    {number(row.forecast_demand)} <small>units</small>
                  </td>
                  <td
                    data-label="Suggested reorder"
                    className={`reorder-quantity ${status === "needed" ? "reorder-quantity-needed" : ""}`}
                  >
                    {status === "incomplete" ? (
                      <span className="reorder-unavailable">
                        New forecast required
                      </span>
                    ) : (
                      <>
                        <strong>{number(row.recommended_reorder)}</strong>{" "}
                        <small>units</small>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <footer className="reorder-footer">
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 10v6m0-9v1" />
        </svg>
        <p>
          Advisory quantities. Review before ordering and record received stock
          in Inventory.
        </p>
      </footer>
    </section>
  );
}
