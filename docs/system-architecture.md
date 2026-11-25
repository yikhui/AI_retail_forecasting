# Retail AI Forecasting — system design

This describes the current implementation inspected on 23 November 2026. It is a logical architecture, not a claim about a deployed production environment. Older workflow reviews describe superseded sales behavior; this document follows the current code and README.

![System architecture](system-architecture.png)

Open `system-architecture.drawio` in diagrams.net to edit the diagram. The SVG is a scalable image; the PNG is suitable for reports. Run `python docs/generate_architecture.py` from the repository root to regenerate all three.

## Components and responsibilities

| Component | Responsibility | Implementation |
| --- | --- | --- |
| Browser application | Retail screens, charts, CSV uploads/downloads, session state, role-aware controls | `frontend/src/App.jsx`, `context/AuthContext.jsx`, `pages/`, `components/` |
| Express API | Authentication, session validation, authorization, inventory and sales transactions, forecast persistence, dashboard and reports | `backend/server.js`, `routes/`, `controllers/`, `middleware/authMiddleware.js` |
| FastAPI service | Operational training, model comparison, saved-model inference, replenishment calculations, independent benchmarks and legacy compatibility | `ai-service/main.py`, `operational_api.py`, `operational.py`, `replenishment.py`, `benchmark/` |
| Supabase PostgreSQL | Operational records, account sessions, inventory history, versioned forecasts, experiment metadata | `database/schema.sql` and additive SQL files |
| Backend local filesystem | Product and profile images, exposed under `/uploads` | `backend/uploads/` |
| AI local filesystem | Fitted models, preprocessing, training snapshots, evaluation predictions, version pointers, benchmark outputs and job records | `ai-service/operational-models/`, benchmark output directories, `legacy-runs/` |

The browser calls Express using HTTP/JSON and bearer tokens. Express forwards AI requests and their authorization header to FastAPI. FastAPI calls Express `/api/auth/me` to validate current sessions and roles. Both services connect directly to PostgreSQL using server credentials over TLS. Authentication is implemented by the application, with bcrypt password hashing, JWTs and database-backed sessions.

The frontend uses the API at `http://localhost:5000/api`; Express defaults to port 5000 and FastAPI to port 8000. Vite prints its frontend development address. These are development addresses; no production ingress or hosting topology is established by these files.

## Core data flows

### Sales import and inventory receipts

1. An authenticated user submits a sales CSV for validation. Validation checks existing products, metadata, dates, quantities and duplicate product/date pairs without changing inventory.
2. Import runs atomically: it saves sales and deducts aggregate units for each product. Invalid data or insufficient stock rejects the entire import.
3. Receiving stock increments the selected product's inventory in a transaction.
4. Database triggers record inventory movements and update daily snapshots. Forecasting and reporting subsequently read the committed records.

### Operational model lifecycle

```mermaid
flowchart LR
    A[Admin starts training] --> B[Shared in-process job queue]
    B --> C[Load daily PostgreSQL sales]
    C --> D[Past-only features and chronological evaluation]
    D --> E[XGBoost / Random Forest / Prophet]
    E --> F[Save versioned models and evaluation artifacts]
    F --> G[Synchronize experiment metadata to PostgreSQL]
    G --> H{First synchronized run?}
    H -->|Yes| I[Activate lowest-validation-MAE model]
    H -->|No| J[Candidate for Admin review]
    J --> K[Admin activates selected run]
```

Operational training requires sufficient observed history, including at least 100 distinct sales dates. Model selection uses validation MAE; held-out test results remain separate. Training evaluates recursive seven-day forecasts and then refits deployment models on available history. Inference loads those fitted artifacts without fitting again. Missing dates remain unknown rather than automatically becoming zero sales.

### Generate, save and consume forecasts

```mermaid
sequenceDiagram
    actor User
    participant UI as React frontend
    participant API as Express API
    participant AI as FastAPI
    participant DB as PostgreSQL
    participant Files as Model artifacts
    User->>UI: Select product, model and horizon
    UI->>API: POST /api/forecast/operational/predict
    API->>AI: POST /operational/predict + bearer token
    AI->>API: GET /api/auth/me
    API->>DB: Validate active session and role
    DB-->>API: Session and user
    API-->>AI: Authorized user
    AI->>DB: Read current product, stock and daily sales
    AI->>Files: Load selected fitted model version
    AI-->>API: Forecast, version metadata and advice
    alt Model comparison
        API-->>UI: Preview without saving
    else Generate and save
        API->>DB: Append versioned forecast batch
        API-->>UI: Saved forecast response
    end
    UI->>API: Dashboard / reports / advice request
    API->>DB: Read current forecast batch and current inventory
    API-->>UI: Results, CSV export or refreshed reorder advice
```

`forecast_results` retains historical batches. `current_forecast_results` selects the newest batch per product, so saving a shorter horizon does not reveal leftover days from an older run. Advice is recalculated from current inventory and remaining saved demand; the Forecasting UI refreshes it every 30 seconds. Advice does not create purchase orders or change inventory.

### Independent dataset benchmarks

Benchmark jobs read a configured local CSV using store-local identities. They retain their own artifacts and support historical comparisons/backtests. Optional PostgreSQL synchronization stores experiment metadata when enabled. Dataset identities are not implicitly mapped to operational product IDs, and benchmark previews do not publish into live `forecast_results`. Legacy XGBoost endpoints remain a separate compatibility path.

## Persistence and access boundaries

| Data group | Main database objects |
| --- | --- |
| Identity and audit | `roles`, `users`, `auth_sessions`, `user_activity_log` |
| Retail operations | `products`, `inventory`, `sales_history` |
| Inventory history | `inventory_movements`, `inventory_snapshots` |
| Published demand | `forecast_results`, `current_forecast_results` view |
| Model metadata | `forecasting_experiments`, `forecasting_models`, `model_evaluations` |

Both Admin and Store Manager use operational modules. Training, activation, user management and product deletion require Admin access. Server middleware enforces permissions independently of frontend controls. PostgreSQL RLS and revoked browser grants support server-side database access; browsers do not receive database credentials. Saved model binaries remain on disk while associated metadata is synchronized to PostgreSQL.

## Operational constraints

- Run one FastAPI worker: training uses a shared in-process executor and job registry, not a distributed queue. Job records on disk do not establish automatic recovery of interrupted jobs.
- AI requests depend on Express session validation. AI or model unavailability prevents forecasting; ordinary retail operations and stored reports use the Express/database path.
- Preserve model directories, images and PostgreSQL together in backups. Database metadata alone cannot reconstruct fitted models or uploaded images.
- Operational accuracy is evaluated for seven-day recursive forecasts. Thirty-day accuracy and calibrated prediction intervals are not established. Histories can bridge up to 28 stale days with disclosed predictions; older histories require recent observations.
- The repository does not establish a load balancer, container orchestrator, distributed cache, external message broker or production autoscaling arrangement. These are future design choices.

## Source references

The architecture was checked against `backend/server.js`, `backend/routes/forecastRoutes.js`, `backend/controllers/forecastController.js`, `ai-service/main.py`, `ai-service/operational_api.py`, `database/schema.sql`, `database/workflow.sql`, and the current `README.md`. This was a source review; no live training, database writes or deployment were performed to create these diagrams.
