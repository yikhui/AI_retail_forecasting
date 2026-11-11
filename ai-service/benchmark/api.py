"""Authenticated benchmark API mounted by the existing FastAPI application."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import threading
import uuid
from typing import Literal

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict

from .dataset import load_dataset
from .evaluation import metrics
from .experiment import EXPERIMENTS, latest, train_experiment, forecast_product, series_context, write_json
from .models import MODELS
from replenishment import recommendation

executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='benchmark')
lock = threading.Lock()
jobs = {}


class TrainRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    source: Literal['benchmark']
    models: list[Literal['xgboost', 'random_forest', 'prophet']] = Field(default_factory=lambda: list(MODELS), min_length=1)


class StockPolicy(BaseModel):
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)
    current_stock: float = Field(ge=0)
    lead_time_days: int = Field(ge=0, le=30)
    review_period_days: int = Field(ge=0, le=30)
    safety_stock: float = Field(default=0, ge=0)
    on_order: float = Field(default=0, ge=0)
    backorders: float = Field(default=0, ge=0)


class BenchmarkPredict(BaseModel):
    model_config = ConfigDict(extra='forbid')
    source: Literal['benchmark'] = 'benchmark'
    product_id: str = Field(min_length=1, max_length=100)
    store_id: str = Field(min_length=1, max_length=100)
    model: Literal['xgboost', 'random_forest', 'prophet', 'auto'] = 'auto'
    horizon: Literal[7, 30] = 7
    run_id: str | None = Field(default=None, min_length=1, max_length=100)
    replenishment: StockPolicy | None = None


def start_training(req, persist=None):
    if len(set(req.models)) != len(req.models):
        raise HTTPException(status_code=422, detail='Duplicate selected models')
    # Validate input before accepting a background task; never report a missing CSV as queued success.
    try:
        load_dataset(export=False)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    with lock:
        if any(job['status'] in ('queued', 'running') for job in jobs.values()):
            raise HTTPException(status_code=409, detail='Benchmark training already running')
        identifier = uuid.uuid4().hex
        jobs[identifier] = dict(job_id=identifier, status='queued', message='Validated dataset; waiting to train',
                                created_at=datetime.now(timezone.utc).isoformat())

    def update(**values):
        with lock:
            jobs[identifier].update(values)
            write_json(EXPERIMENTS / 'jobs' / f'{identifier}.json', jobs[identifier])

    def work():
        try:
            update(status='running')
            report = train_experiment(req.models, progress=lambda message: update(message=message))
            warning = None
            if persist:
                try:
                    persist(report)
                except Exception:
                    warning = 'Local experiment completed; database sync failed. Apply the schema and retry sync.'
            update(status='completed', run_id=report['run_id'], message='Training and evaluation complete', warning=warning)
        except Exception as error:
            update(status='failed', message=str(error))
    executor.submit(work)
    return dict(jobs[identifier])


def generate(req):
    try:
        result = forecast_product(req.product_id, req.store_id, req.model, req.horizon, req.run_id)
        if req.replenishment:
            result['replenishment'] = recommendation(result['predictions'], **req.replenishment.model_dump())
            result['warnings'].append('Stock and supplier values are user-entered assumptions; supplier outcomes have not been validated.')
        return result
    except FileNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


def create_router(require_user, require_admin):
    router = APIRouter(dependencies=[Depends(require_user)])

    @router.get('/models/metrics')
    def model_metrics():
        try:
            return latest()[1]
        except FileNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error

    @router.get('/models/jobs/{job_id}')
    def job_status(job_id: str):
        if job_id in jobs:
            with lock:
                return dict(jobs[job_id])
        if len(job_id) == 32 and all(c in '0123456789abcdef' for c in job_id):
            path = EXPERIMENTS / 'jobs' / f'{job_id}.json'
            if path.exists():
                result = json.loads(path.read_text(encoding='utf-8'))
                if result['status'] in ('queued', 'running'):
                    result.update(status='failed', message='Service restarted before job completion; submit training again')
                return result
        raise HTTPException(status_code=404, detail='Training job not found')

    @router.get('/models/dataset')
    def dataset_profile():
        try:
            return load_dataset(export=False)[1]
        except ValueError as error:
            raise HTTPException(status_code=400, detail=str(error)) from error

    @router.get('/models/series')
    def dataset_series(product_id: str, store_id: str, run_id: str | None = None):
        try:
            return series_context(product_id, store_id, run_id)
        except FileNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        except ValueError as error:
            raise HTTPException(status_code=400, detail=str(error)) from error

    @router.get('/models/compare')
    def compare(product_id: str | None = None, store_id: str | None = None,
                category: str | None = None, horizon: int = 7,
                model: str | None = None, partition: Literal['validation', 'testing'] = 'testing'):
        if horizon not in (7, 30):
            raise HTTPException(status_code=422, detail='Horizon must be 7 or 30')
        try:
            directory, report = latest()
        except FileNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        if model and model not in (*MODELS, 'seasonal_naive'):
            raise HTTPException(status_code=400, detail='Unknown model')
        frame = pd.read_csv(directory / 'predictions.csv', dtype={'product_id': str, 'store_id': str})
        filtered = frame[(frame.horizon == horizon) & (frame.partition == partition)]
        for field, value in [('product_id', product_id), ('store_id', store_id), ('category', category), ('model', model)]:
            if value is not None:
                filtered = filtered[filtered[field] == value]
        comparisons = [dict(model=name, **metrics(group.actual, group.predicted),
                            training_duration=report['models'].get(name, {}).get('training_duration', 0),
                            prediction_duration=report['models'].get(name, {}).get('prediction_duration', 0))
                       for name, group in filtered.groupby('model')]
        categories = [dict(model=name, category=cat, **metrics(group.actual, group.predicted))
                      for (name, cat), group in filtered.groupby(['model', 'category'])]
        # Chart one actual series/origin at a time; never connect different stores' sales.
        chart = filtered
        if not chart.empty:
            first = chart.sort_values(['product_id', 'store_id', 'origin']).iloc[0]
            chart = chart[(chart.product_id == first.product_id) & (chart.store_id == first.store_id) & (chart.origin == first.origin)]
        return dict(run_id=report['run_id'], comparisons=comparisons, categories=categories,
                    observations=chart.to_dict(orient='records'), partition=partition, horizon=horizon,
                    selection_criterion=report['selection'])

    @router.post('/models/replenishment/compare')
    def compare_replenishment(req: BenchmarkPredict):
        if req.replenishment is None:
            raise HTTPException(status_code=422, detail='Stock and lead-time policy is required')
        try:
            report = latest()[1]
        except FileNotFoundError as error:
            raise HTTPException(status_code=404, detail=str(error)) from error
        results = []
        for name in report['models']:
            result = generate(req.model_copy(update={'model': name}))
            results.append(dict(model=name, forecast_demand=result['total_predicted_demand'], **result['replenishment']))
        return dict(source='benchmark_scenario', results=results,
                    warning='Same user-entered policy for every model; not linked to operational inventory or validated supplier outcomes.')

    return router
