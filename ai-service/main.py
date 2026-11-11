import os
import json
import pandas as pd
from dotenv import load_dotenv

import psycopg
from psycopg.rows import dict_row
from pathlib import Path
from fastapi import FastAPI, HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, ConfigDict
from train_model import train as train_pipeline
from predict import forecast, load_model
from benchmark.api import (TrainRequest, BenchmarkPredict, start_training, generate,
                           create_router, StockPolicy)
from replenishment import recommendation

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

app = FastAPI(title="RetailAI Forecasting Service", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

MODEL_PATH = BASE_DIR / "model.pkl"

def legacy_model_path():
    pointer = BASE_DIR / 'legacy-runs' / 'active.json'
    if pointer.exists():
        version = json.loads(pointer.read_text())['run_id']
        path = (pointer.parent / version / 'model.pkl').resolve()
        if path.parent.parent != pointer.parent.resolve():
            raise ValueError('Invalid legacy model version')
        return path
    return MODEL_PATH

# Use the API's session validation so logout and current roles apply here too.
bearer = HTTPBearer(auto_error=False)

def require_user(credentials: HTTPAuthorizationCredentials = Depends(bearer)):
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Authentication required")
    request = Request(os.getenv("AUTH_API_URL", "http://localhost:5000/api/auth/me"),
                      headers={"Authorization": f"Bearer {credentials.credentials}"})
    try:
        with urlopen(request, timeout=10) as response:
            user = json.load(response)["user"]
    except HTTPError as error:
        raise HTTPException(status_code=error.code if error.code in (401, 403) else 503,
                            detail="Session verification failed") from error
    except (URLError, TimeoutError, ValueError, KeyError) as error:
        raise HTTPException(status_code=503, detail="Authentication service unavailable") from error
    if user.get("role") not in ("Admin", "Store Manager"):
        raise HTTPException(status_code=403, detail="Insufficient privileges")
    return user

def require_admin(user=Depends(require_user)):
    if user["role"] != "Admin":
        raise HTTPException(status_code=403, detail="Admin role required")
    return user

def get_db():
    url = os.getenv("SUPABASE_DB_URL")
    if not url:
        raise RuntimeError("SUPABASE_DB_URL is required in ai-service/.env")
    options = {"sslmode": "verify-full", "connect_timeout": 10, "row_factory": dict_row, "prepare_threshold": None}
    ca_cert = os.getenv("SUPABASE_DB_CA_CERT")
    if ca_cert:
        # Relative paths are resolved from the ai-service folder, not the current directory.
        ca_path = (BASE_DIR / ca_cert).resolve()
        if not ca_path.is_file():
            raise RuntimeError(f"Supabase CA certificate not found at {ca_path}. Check SUPABASE_DB_CA_CERT in ai-service/.env.")
        options["sslrootcert"] = str(ca_path)
    return psycopg.connect(url, **options)

def load_training_data():
    """Load historical sales; stock snapshots are unavailable and remain missing."""
    with get_db() as db, db.cursor() as cur:
        cur.execute("""
            SELECT 
                sh.product_id, sh.sale_date, SUM(sh.quantity_sold) AS quantity_sold,
                MAX(sh.promotion_flag) AS promotion_flag,
                p.category, p.brand,
                NULL::numeric AS current_stock
            FROM sales_history sh
            JOIN products p ON sh.product_id = p.id

            WHERE sh.sale_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
            GROUP BY sh.product_id, sh.sale_date, p.category, p.brand
            ORDER BY sh.product_id, sh.sale_date
        """)
        rows = cur.fetchall()

    return pd.DataFrame(rows)


@app.get("/")
def root():
    return {"message": "RetailAI Forecasting Service is running"}


@app.get("/health")
def health():
    return {"status": "ok", "model_exists": legacy_model_path().exists(),
            "operational_models_exist": (BASE_DIR / 'operational-models' / 'active.json').exists()}


class LegacyTrainRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')


@app.post("/train", dependencies=[Depends(require_admin)])
def train_model(req: TrainRequest | LegacyTrainRequest | None = None):
    """Train, tune, calibrate and evaluate using chronological sales dates."""
    try:
        if isinstance(req, TrainRequest):
            from benchmark.persistence import persist_if_enabled
            from fastapi.responses import JSONResponse
            return JSONResponse(status_code=202, content=start_training(req, lambda report: persist_if_enabled(report, get_db)))
        from datetime import datetime, timezone
        import uuid
        from benchmark.experiment import write_json
        run_id = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8]
        target = BASE_DIR / 'legacy-runs' / run_id / 'model.pkl'
        metrics = train_pipeline(load_training_data(), target, source="database sales history")
        write_json(BASE_DIR / 'legacy-runs' / 'active.json', {'run_id': run_id})
        return {"status": "success", "metrics": metrics}
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

@app.get("/metrics", dependencies=[Depends(require_user)])
def get_metrics():
    if not legacy_model_path().exists():
        raise HTTPException(status_code=404, detail="Model not trained yet")
    return load_model(legacy_model_path())["metrics"]

class PredictRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    product_id: int = Field(gt=0, le=2147483647)
    horizon_days: int = Field(default=30, ge=1, le=90)
    promotions: dict[str, int] = Field(default_factory=dict)
    replenishment: StockPolicy | None = None


@app.post("/predict", dependencies=[Depends(require_user)])
def predict(req: BenchmarkPredict | PredictRequest):
    """Generate demand forecast for a given product and horizon."""
    if isinstance(req, BenchmarkPredict):
        return generate(req)
    if not legacy_model_path().exists():
        raise HTTPException(status_code=400, detail="Model not trained yet. Call /train first.")

    artifact = load_model(legacy_model_path())

    with get_db() as db, db.cursor() as cur:

        # Get product info
        cur.execute("SELECT p.category, p.brand FROM products p WHERE p.id = %s", (req.product_id,))
        product = cur.fetchone()
        if not product:
            raise HTTPException(status_code=404, detail=f"Product {req.product_id} not found")

        # Get current stock
        cur.execute("SELECT COALESCE(quantity_in_stock, 0) as stock FROM inventory WHERE product_id = %s", (req.product_id,))
        inv_row = cur.fetchone()
        current_stock = inv_row["stock"] if inv_row else 0

        # Get recent sales for lag features
        cur.execute("""
            SELECT sale_date, SUM(quantity_sold) AS quantity_sold FROM sales_history
            WHERE product_id = %s AND sale_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
            GROUP BY sale_date ORDER BY sale_date DESC LIMIT 182
        """, (req.product_id,))
        recent_sales = cur.fetchall()

    history = pd.DataFrame(recent_sales)
    if not history.empty:
        history["product_id"] = req.product_id
        history["category"] = product["category"]
        history["brand"] = product["brand"]
    try:
        result = forecast(artifact, history, req.product_id, product["category"],
                        product["brand"], current_stock, req.horizon_days,
                        promotions=req.promotions)
        result['model_version'] = str(legacy_model_path().relative_to(BASE_DIR)) if legacy_model_path().is_relative_to(BASE_DIR) else legacy_model_path().name
        if req.replenishment:
            # Actual operational inventory overrides any supplied stock scenario.
            policy = req.replenishment.model_dump()
            policy['current_stock'] = float(current_stock)
            result['replenishment'] = recommendation(result['predictions'], **policy)
            result['recommended_reorder'] = result['suggested_reorder'] = result['replenishment']['recommended_reorder']
        return result
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

@app.get("/sales-history/{product_id}", dependencies=[Depends(require_user)])
def get_sales_history(product_id: int):
    """Return daily sales for the latest 26 weeks, for chart display."""
    with get_db() as db, db.cursor() as cur:
        cur.execute("""
            SELECT sale_date::text AS sale_date, SUM(quantity_sold) AS quantity_sold
            FROM sales_history
            WHERE product_id = %s
              AND sale_date > (SELECT MAX(sale_date) - 182 FROM sales_history WHERE product_id = %s)
            GROUP BY sale_date
            ORDER BY sale_date
        """, (product_id, product_id))
        rows = cur.fetchall()

    return {"product_id": product_id, "history": rows}


app.include_router(create_router(require_user, require_admin))
from operational_api import create_router as create_operational_router
app.include_router(create_operational_router(require_user, require_admin, lambda: get_db(), lambda: load_training_data()))
