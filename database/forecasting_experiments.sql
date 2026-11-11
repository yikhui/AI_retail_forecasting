-- Additive benchmark storage. External identifiers never reference operational products.
CREATE TABLE IF NOT EXISTS public.forecasting_experiments (
    run_id TEXT PRIMARY KEY,
    dataset_fingerprint TEXT NOT NULL,
    trained_at TIMESTAMPTZ NOT NULL,
    report JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS public.forecasting_models (
    run_id TEXT NOT NULL REFERENCES public.forecasting_experiments(run_id) ON DELETE CASCADE,
    model_name TEXT NOT NULL CHECK (model_name IN ('xgboost', 'random_forest', 'prophet')),
    model_version TEXT NOT NULL,
    training_status TEXT NOT NULL,
    artifact_path TEXT NOT NULL,
    metadata JSONB NOT NULL,
    PRIMARY KEY (run_id, model_name)
);
CREATE TABLE IF NOT EXISTS public.model_evaluations (
    run_id TEXT NOT NULL REFERENCES public.forecasting_experiments(run_id) ON DELETE CASCADE,
    evaluation_index INT NOT NULL,
    model_name TEXT NOT NULL,
    partition TEXT NOT NULL CHECK (partition IN ('validation', 'testing')),
    level TEXT NOT NULL,
    product_id TEXT,
    store_id TEXT,
    category TEXT,
    horizon INT CHECK (horizon IN (7, 30)),
    mae DOUBLE PRECISION NOT NULL,
    rmse DOUBLE PRECISION NOT NULL,
    wape DOUBLE PRECISION,
    r2 DOUBLE PRECISION,
    observations INT NOT NULL,
    PRIMARY KEY (run_id, evaluation_index)
);
CREATE INDEX IF NOT EXISTS model_evaluations_filter_idx ON public.model_evaluations(run_id, product_id, store_id, horizon);
ALTER TABLE public.forecasting_experiments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forecasting_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.model_evaluations ENABLE ROW LEVEL SECURITY;
-- Matches existing application JWT/session authorization through privileged servers.
REVOKE ALL ON public.forecasting_experiments, public.forecasting_models, public.model_evaluations FROM PUBLIC, anon, authenticated;
-- Daily benchmark observations remain in versioned server-side predictions.csv;
-- operational forecast_results and its product foreign key remain intact.
