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
from pydantic import BaseModel, Field
from train_model import train as train_pipeline
from predict import forecast, load_model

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
                sh.product_id, sh.sale_date, sh.quantity_sold,
                sh.promotion_flag,
                p.category, p.brand,
                NULL::numeric AS current_stock
            FROM sales_history sh
            JOIN products p ON sh.product_id = p.id

            ORDER BY sh.product_id, sh.sale_date
        """)
        rows = cur.fetchall()

    return pd.DataFrame(rows)


@app.get("/")
def root():
    return {"message": "RetailAI Forecasting Service is running"}


@app.get("/health")
def health():
    return {"status": "ok", "model_exists": os.path.exists(MODEL_PATH)}


@app.post("/train", dependencies=[Depends(require_admin)])
def train_model():
    """Train, tune, calibrate and evaluate using chronological sales dates."""
    try:
        metrics = train_pipeline(load_training_data(), MODEL_PATH, source="database sales history")
        return {"status": "success", "metrics": metrics}
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

@app.get("/metrics", dependencies=[Depends(require_user)])
def get_metrics():
    if not MODEL_PATH.exists():
        raise HTTPException(status_code=404, detail="Model not trained yet")
    return load_model(MODEL_PATH)["metrics"]

class PredictRequest(BaseModel):
    product_id: int
    horizon_days: int = Field(default=30, ge=1, le=90)
    promotions: dict[str, int] = Field(default_factory=dict)


@app.post("/predict", dependencies=[Depends(require_user)])
def predict(req: PredictRequest):
    """Generate demand forecast for a given product and horizon."""
    if not os.path.exists(MODEL_PATH):
        raise HTTPException(status_code=400, detail="Model not trained yet. Call /train first.")

    artifact = load_model(MODEL_PATH)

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
            SELECT sale_date, quantity_sold FROM sales_history 
            WHERE product_id = %s ORDER BY sale_date DESC LIMIT 30
        """, (req.product_id,))
        recent_sales = cur.fetchall()

    history = pd.DataFrame(recent_sales)
    if not history.empty:
        history["product_id"] = req.product_id
        history["category"] = product["category"]
        history["brand"] = product["brand"]
    try:
        return forecast(artifact, history, req.product_id, product["category"],
                        product["brand"], current_stock, req.horizon_days,
                        promotions=req.promotions)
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
