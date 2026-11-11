# Requested inventory, sales and forecasting updates

This update applies the user's follow-up instructions. Other modules, model training procedures, saved models and existing records remain unchanged.

- **Receive stock:** redesigned the section with a searchable SKU/product dropdown backed by the existing product API. It supports keyboard selection, displays stock on hand and the balance after receipt, retains the product for rapid repeated entries, and leaves a 28px gap before the inventory list. Opening/searching the list fetches current catalog records, including newly added/imported products. Product creation/import already saves products and starting balances transactionally; that behavior is preserved.
- **Sales:** removed the manual sale form and its POST endpoint. CSV imports now sum units per product across all uploaded dates, lock/check stock, deduct inventory and save sales in one transaction. Validation never deducts stock. Insufficient stock rejects the entire file, and existing duplicate protection prevents repeat deductions. The movement ledger records the import as `sales_import`, with the acting user. Existing uploaded sales are not deducted again.
- **Forecasting:** removed the live/dataset selector and all dataset requests from this page. It always uses the existing live Supabase forecasting component. Dataset training/testing and model analytics remain available. Redesigned reorder advice with status labels, readable product/SKU information, clear stock/demand/reorder quantities, refresh feedback, and responsive layouts.

## Verification

- All 68 backend tests passed, including PostgreSQL integration tests using session-local temporary tables. The live workflow test covers receipt increments, CSV validation without writes, summed deductions, duplicate retries, insufficient stock, ledger entries and rollback after a sales insert fails. It also verifies newly added/imported products and balances are immediately searchable.
- Frontend lint and production build passed. The existing bundle-size warning remains.
- Browser checks passed for SKU/name search, keyboard selection, newly available products, receipt payloads and stock preview, the inventory/list gap, removal of manual sales, CSV deduction feedback, live-only forecasting, reorder statuses and refresh error recovery. Forecasting was checked at 1440/900/390/320px, and the receipt section was inspected on desktop/mobile. Browser API calls were isolated stubs; PostgreSQL behavior was verified separately.
- No live inventory or sales records were changed during testing. No database migration, retraining or model overwrite was needed.

Changed code: `StockTransaction.jsx`, new `ProductSkuPicker.jsx` and `StockTransaction.css`, new `ReorderRecommendations.jsx`, `OperationalForecast.jsx`, `Forecasting.jsx`, `Forecasting.css`, `Sales.jsx`, the receipt import in `Inventory.jsx`, one source-description sentence in `ModelAnalytics.jsx`, `salesController.js`, `stockTransaction.js`, and sales/product route wiring. Relevant sales, receipt and live workflow tests and README were updated.

Screenshots: [receipt desktop](screenshots/receive-stock-desktop.png), [receipt mobile](screenshots/receive-stock-mobile.png), [reorder desktop](screenshots/reorder-recommendations-desktop.png), [reorder mobile](screenshots/reorder-recommendations-mobile.png).
