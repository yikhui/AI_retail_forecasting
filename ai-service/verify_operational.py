"""Read-only live AI verification. Does not publish forecasts or alter stock/sales."""
import json
from pathlib import Path
from fastapi.testclient import TestClient
import main
import operational


def verify():
    _, report = operational.active_run()
    product = int(report['product_ids'][0])
    main.app.dependency_overrides[main.require_user] = lambda: {'role': 'Store Manager'}
    try:
        with TestClient(main.app) as client:
            response = client.post('/operational/predict', json=dict(product_id=product, horizon_days=7, compare=True, run_id=report['run_id']))
            response.raise_for_status()
            result = response.json()
        assert {row['model'] for row in result['comparisons']} == set(operational.MODELS)
        assert all(len(row['predictions']) == 7 for row in result['comparisons'])
        with main.get_db() as db, db.cursor() as cur:
            cur.execute('SELECT COUNT(*) AS n FROM forecasting_models WHERE run_id=%s', (report['run_id'],))
            assert cur.fetchone()['n'] == 3
            cur.execute('SELECT COUNT(*) AS n FROM model_evaluations WHERE run_id=%s', (report['run_id'],))
            assert cur.fetchone()['n'] == 6
            cur.execute('SELECT sku,name FROM products WHERE id=%s', (product,))
            product_info = cur.fetchone()
        preview = Path(__file__).resolve().parents[1] / '.tools' / 'operational-preview.json'
        preview.parent.mkdir(exist_ok=True)
        preview.write_text(json.dumps(dict(report=report, result=result, product=product_info)), encoding='utf-8')
        print(json.dumps(dict(status='passed', version=report['run_id'], product_id=product,
                              models=[dict(model=row['model'], demand=row['total_predicted_demand'],
                                           stock=row['current_stock'], first_date=row['predictions'][0]['date']) for row in result['comparisons']],
                              database_models=3, database_evaluations=6)))
    finally:
        main.app.dependency_overrides.clear()


if __name__ == '__main__': verify()
