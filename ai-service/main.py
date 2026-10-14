import os
import json
import joblib
import numpy as np
import pandas as pd
from datetime import datetime, timedelta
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
from sklearn.model_selection import train_test_split
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.preprocessing import LabelEncoder
from xgboost import XGBRegressor

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

app = FastAPI(title="RetailAI Forecasting Service", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

MODEL_PATH = BASE_DIR / "model.joblib"
ENCODER_PATH = BASE_DIR / "encoders.joblib"
METRICS_PATH = BASE_DIR / "metrics.json"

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

# ─── DB Connection ───────────────────────────────────────────────────────────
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

# ─── Feature Engineering ─────────────────────────────────────────────────────
def build_features(df: pd.DataFrame, encoders: dict = None, fit: bool = False):
    """Build ML features from a sales+product dataframe."""
    df = df.copy()
    df["sale_date"] = pd.to_datetime(df["sale_date"])
    df["month"] = df["sale_date"].dt.month
    df["day_of_week"] = df["sale_date"].dt.dayofweek
    df["day_of_month"] = df["sale_date"].dt.day
    df["quarter"] = df["sale_date"].dt.quarter
    df["is_weekend"] = (df["day_of_week"] >= 5).astype(int)

    cat_cols = ["category", "brand"]
    if fit:
        encoders = {}
        for col in cat_cols:
            le = LabelEncoder()
            df[col + "_enc"] = le.fit_transform(df[col].astype(str))
            encoders[col] = le
    else:
        for col in cat_cols:
            le = encoders[col]
            known = set(le.classes_)
            df[col + "_enc"] = df[col].astype(str).apply(
                lambda x: le.transform([x])[0] if x in known else -1
            )

    feature_cols = [
        "month", "day_of_week", "day_of_month", "quarter", "is_weekend",
        "category_enc", "brand_enc", "promotion_flag",
        "current_stock", "lag_7", "lag_14", "rolling_mean_7"
    ]
    return df, feature_cols, encoders


def load_training_data():
    """Load and join sales_history + products + inventory from Supabase PostgreSQL."""
    with get_db() as db, db.cursor() as cur:
        cur.execute("""
            SELECT 
                sh.product_id, sh.sale_date, sh.quantity_sold,
                sh.promotion_flag,
                p.category, p.brand,
                COALESCE(i.quantity_in_stock, 0) AS current_stock
            FROM sales_history sh
            JOIN products p ON sh.product_id = p.id
            LEFT JOIN inventory i ON i.product_id = sh.product_id
            ORDER BY sh.product_id, sh.sale_date
        """)
        rows = cur.fetchall()

    return pd.DataFrame(rows)


def add_lag_features(df: pd.DataFrame) -> pd.DataFrame:
    """Add lag and rolling mean features per product."""
    df = df.sort_values(["product_id", "sale_date"]).copy()
    df["lag_7"] = df.groupby("product_id")["quantity_sold"].shift(7).fillna(0)
    df["lag_14"] = df.groupby("product_id")["quantity_sold"].shift(14).fillna(0)
    df["rolling_mean_7"] = (
        df.groupby("product_id")["quantity_sold"]
        .transform(lambda x: x.rolling(7, min_periods=1).mean())
        .fillna(0)
    )
    return df


# ─── Endpoints ───────────────────────────────────────────────────────────────
@app.get("/")
def root():
    return {"message": "RetailAI Forecasting Service is running"}


@app.get("/health")
def health():
    return {"status": "ok", "model_exists": os.path.exists(MODEL_PATH)}


@app.post("/train", dependencies=[Depends(require_admin)])
def train_model():
    """Train XGBoost model on all historical sales data."""
    try:
        df = load_training_data()
        if df.empty or len(df) < 20:
            raise HTTPException(status_code=400, detail="Not enough sales data to train (need at least 20 records)")

        df = add_lag_features(df)
        df, feature_cols, encoders = build_features(df, fit=True)

        X = df[feature_cols].values
        y = df["quantity_sold"].values

        X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

        model = XGBRegressor(
            n_estimators=200,
            max_depth=5,
            learning_rate=0.08,
            subsample=0.8,
            colsample_bytree=0.8,
            random_state=42,
            verbosity=0,
        )
        model.fit(X_train, y_train, eval_set=[(X_test, y_test)], verbose=False)

        y_pred = model.predict(X_test)
        mae = float(mean_absolute_error(y_test, y_pred))
        rmse = float(np.sqrt(mean_squared_error(y_test, y_pred)))
        r2 = float(r2_score(y_test, y_pred))

        joblib.dump(model, MODEL_PATH)
        joblib.dump(encoders, ENCODER_PATH)

        metrics = {"mae": round(mae, 4), "rmse": round(rmse, 4), "r2": round(r2, 4),
                   "trained_at": datetime.now().isoformat(), "train_samples": len(X_train),
                   "test_samples": len(X_test)}
        with open(METRICS_PATH, "w") as f:
            json.dump(metrics, f)

        return {"status": "success", "metrics": metrics}

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/metrics", dependencies=[Depends(require_user)])
def get_metrics():
    if not os.path.exists(METRICS_PATH):
        raise HTTPException(status_code=404, detail="Model not trained yet")
    with open(METRICS_PATH) as f:
        return json.load(f)


class PredictRequest(BaseModel):
    product_id: int
    horizon_days: int = Field(default=30, ge=1, le=90)


@app.post("/predict", dependencies=[Depends(require_user)])
def predict(req: PredictRequest):
    """Generate demand forecast for a given product and horizon."""
    if not os.path.exists(MODEL_PATH):
        raise HTTPException(status_code=400, detail="Model not trained yet. Call /train first.")

    model = joblib.load(MODEL_PATH)
    encoders = joblib.load(ENCODER_PATH)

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

    # Build lag values from recent history
    recent_qty = [r["quantity_sold"] for r in recent_sales]
    lag_7 = float(recent_qty[6]) if len(recent_qty) >= 7 else (float(recent_qty[-1]) if recent_qty else 1.0)
    lag_14 = float(recent_qty[13]) if len(recent_qty) >= 14 else (float(recent_qty[-1]) if recent_qty else 1.0)
    rolling_mean_7 = float(np.mean(recent_qty[:7])) if recent_qty else 1.0

    # Encode category and brand
    cat_enc = encoders["category"].transform([product["category"]])[0] if product["category"] in encoders["category"].classes_ else 0
    brand_enc = encoders["brand"].transform([product["brand"]])[0] if product["brand"] in encoders["brand"].classes_ else 0

    start_date = datetime.now()
    predictions = []
    total_predicted = 0

    for i in range(req.horizon_days):
        forecast_date = start_date + timedelta(days=i)
        month = forecast_date.month
        dow = forecast_date.weekday()
        dom = forecast_date.day
        quarter = (month - 1) // 3 + 1
        is_weekend = 1 if dow >= 5 else 0
        # Mark promotional periods (weekend + Q3/Q4 or month-end)
        promo = 1 if (is_weekend and month in [5, 6, 11, 12]) or dom >= 28 else 0

        features = np.array([[month, dow, dom, quarter, is_weekend,
                               cat_enc, brand_enc, promo,
                               current_stock, lag_7, lag_14, rolling_mean_7]])
        pred = float(model.predict(features)[0])
        pred = max(0.0, round(pred, 2))

        # Update lag values for next day (rolling window)
        rolling_mean_7 = float(np.mean([pred] + [lag_7, lag_14, rolling_mean_7, rolling_mean_7, rolling_mean_7, rolling_mean_7]))
        lag_14 = lag_7
        lag_7 = pred

        # Simple confidence interval (±15%)
        ci_lower = max(0, round(pred * 0.85, 2))
        ci_upper = round(pred * 1.15, 2)

        total_predicted += pred
        predictions.append({
            "date": forecast_date.strftime("%Y-%m-%d"),
            "predicted_demand": pred,
            "ci_lower": ci_lower,
            "ci_upper": ci_upper,
            "promotion_flag": promo
        })

    # Suggested reorder: if total forecast > current stock, suggest the difference + 20% buffer
    avg_daily = total_predicted / req.horizon_days
    suggested_reorder = max(0, round(total_predicted - current_stock + (avg_daily * 7)))

    return {
        "product_id": req.product_id,
        "horizon_days": req.horizon_days,
        "total_predicted_demand": round(total_predicted, 1),
        "suggested_reorder": suggested_reorder,
        "current_stock": current_stock,
        "predictions": predictions
    }


@app.get("/sales-history/{product_id}", dependencies=[Depends(require_user)])
def get_sales_history(product_id: int):
    """Return aggregated monthly sales for chart display."""
    with get_db() as db, db.cursor() as cur:
        cur.execute("""
            SELECT 
                TO_CHAR(sale_date, 'YYYY-MM') AS month,
                SUM(quantity_sold) AS total_qty,
                SUM(total_amount) AS total_revenue
            FROM sales_history
            WHERE product_id = %s
            GROUP BY TO_CHAR(sale_date, 'YYYY-MM')
            ORDER BY month
        """, (product_id,))
        rows = cur.fetchall()

    return {"product_id": product_id, "history": rows}
