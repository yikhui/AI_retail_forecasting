"""Authenticated operational routes; shared background queue, no automatic retraining."""
from datetime import datetime, timezone
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from benchmark import api as queue
from benchmark.api import StockPolicy
from benchmark.experiment import write_json
import operational


class ForecastRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    product_id: int = Field(gt=0, le=2147483647)
    horizon_days: int = Field(default=30, ge=1, le=90)
    model: Literal['auto', 'xgboost', 'random_forest', 'prophet'] = 'auto'
    compare: bool = False
    run_id: str | None = None
    replenishment: StockPolicy | None = None


class ActivateRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    run_id: str = Field(min_length=1, max_length=100)


def create_router(require_user, require_admin, get_db, load_training_data):
    router = APIRouter(prefix='/operational', dependencies=[Depends(require_user)])

    @router.get('/models')
    def models():
        active, candidate = None, None
        try:
            active = operational.active_run()[1]
        except FileNotFoundError:
            pass
        pointer = operational.ROOT / 'latest.json'
        if pointer.exists():
            import json
            candidate = operational.read_run(json.loads(pointer.read_text())['run_id'])[1]
        return dict(active=active, candidate=candidate)

    @router.post('/train', dependencies=[Depends(require_admin)])
    def train():
        with queue.lock:
            if any(job['status'] in ('queued', 'running') for job in queue.jobs.values()):
                raise HTTPException(status_code=409, detail='Model training already running')
            identifier = uuid.uuid4().hex
            queue.jobs[identifier] = dict(job_id=identifier, source='operational', status='queued',
                                         created_at=datetime.now(timezone.utc).isoformat(), message='Queued Supabase sales training')

        def update(**values):
            with queue.lock:
                queue.jobs[identifier].update(values)
                write_json(queue.EXPERIMENTS / 'jobs' / f'{identifier}.json', queue.jobs[identifier])

        def work():
            try:
                update(status='running', message='Loading latest Supabase daily sales')
                report = operational.train(load_training_data(), get_db, progress=lambda message: update(message=message))
                update(status='completed', run_id=report['run_id'], message='Three models evaluated and saved. Review the candidate before activating an update.')
            except Exception as error:
                update(status='failed', message=str(error))
        queue.executor.submit(work)
        return JSONResponse(status_code=202, content=dict(queue.jobs[identifier]))

    @router.post('/activate', dependencies=[Depends(require_admin)])
    def activate(req: ActivateRequest):
        try:
            return operational.activate(req.run_id)
        except (FileNotFoundError, ValueError) as error:
            raise HTTPException(status_code=400, detail=str(error)) from error

    @router.post('/predict')
    def predict(req: ForecastRequest):
        with get_db() as db, db.cursor() as cur:
            cur.execute('SELECT id FROM products WHERE id=%s', (req.product_id,))
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail='Product not found')
            cur.execute('SELECT quantity_in_stock AS stock FROM inventory WHERE product_id=%s', (req.product_id,))
            stock = cur.fetchone()
            cur.execute('''SELECT sh.product_id, sh.sale_date, SUM(sh.quantity_sold) AS quantity_sold, p.category
                FROM sales_history sh JOIN products p ON p.id=sh.product_id
                WHERE sh.product_id=%s AND sh.sale_date <= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
                GROUP BY sh.product_id,sh.sale_date,p.category ORDER BY sh.sale_date''', (req.product_id,))
            import pandas as pd
            data = pd.DataFrame(cur.fetchall())
        try:
            return operational.forecast(data, req.product_id, stock['stock'] if stock else 0,
                                        req.horizon_days, req.model, req.compare,
                                        policy=req.replenishment.model_dump() if req.replenishment else None, run_id=req.run_id)
        except FileNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        except ValueError as error:
            raise HTTPException(status_code=400, detail=str(error)) from error

    return router
