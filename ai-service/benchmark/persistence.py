"""Optional transactional Supabase metadata sync; large artifacts stay on the server."""
import json
import os


def persist_report(report, get_db):
    from psycopg.types.json import Jsonb
    with get_db() as connection, connection.cursor() as cursor:
        cursor.execute('''INSERT INTO forecasting_experiments(run_id, dataset_fingerprint, trained_at, report)
            VALUES (%s,%s,%s,%s) ON CONFLICT (run_id) DO UPDATE SET report=EXCLUDED.report''',
                       (report['run_id'], report['dataset']['fingerprint'], report['trained_at'], Jsonb(report)))
        for name, model in report['models'].items():
            cursor.execute('''INSERT INTO forecasting_models(run_id,model_name,model_version,training_status,artifact_path,metadata)
                VALUES (%s,%s,%s,'completed',%s,%s) ON CONFLICT (run_id,model_name)
                DO UPDATE SET metadata=EXCLUDED.metadata, artifact_path=EXCLUDED.artifact_path''',
                           (report['run_id'], name, report['run_id'], model['artifact_path'], Jsonb(model)))
        cursor.execute('DELETE FROM model_evaluations WHERE run_id=%s', (report['run_id'],))
        for index, row in enumerate(report['evaluations']):
            cursor.execute('''INSERT INTO model_evaluations(run_id,evaluation_index,model_name,partition,level,
                product_id,store_id,category,horizon,mae,rmse,wape,r2,observations)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)''',
                           (report['run_id'], index, row['model'], row['partition'], row['level'],
                            row.get('product_id'), row.get('store_id'), row.get('category'), row.get('horizon'),
                            row['mae'], row['rmse'], row['wape'], row['r2'], row['observations']))


def persist_if_enabled(report, get_db):
    if os.getenv('FORECAST_PERSIST_DB', 'false').casefold() == 'true':
        persist_report(report, get_db)


if __name__ == '__main__':
    from main import get_db
    from .experiment import latest
    persist_report(latest()[1], get_db)
    print(json.dumps({'status': 'synced', 'run_id': latest()[1]['run_id']}))
