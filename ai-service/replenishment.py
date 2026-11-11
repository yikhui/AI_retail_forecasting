"""Target-stock policy shared by benchmark scenarios and optional operational inputs."""
import math


def recommendation(predictions, current_stock, lead_time_days, review_period_days,
                   safety_stock=0, on_order=0, backorders=0):
    for value in (current_stock, safety_stock, on_order, backorders):
        if not math.isfinite(value) or value < 0:
            raise ValueError('Stock quantities must be finite and nonnegative')
    if any(not isinstance(n, int) or n < 0 for n in (lead_time_days, review_period_days)):
        raise ValueError('Lead time and review period must be nonnegative whole days')
    required = lead_time_days + review_period_days
    if required < 1 or len(predictions) < required:
        raise ValueError(f'Forecast must cover the full lead time + review period ({required} days)')
    values = [float(row['predicted_demand']) for row in predictions]
    if any(not math.isfinite(n) or n < 0 for n in values):
        raise ValueError('Forecast demand must be finite and nonnegative')
    lead_demand = sum(values[:lead_time_days])
    target = sum(values[:required]) + safety_stock
    position = current_stock + on_order - backorders
    return dict(expected_lead_time_demand=round(lead_demand, 4), reorder_point=round(lead_demand + safety_stock, 4),
                target_stock=round(target, 4), inventory_position=round(position, 4),
                recommended_reorder=round(max(target - position, 0), 4),
                lead_time_days=lead_time_days, review_period_days=review_period_days,
                safety_stock=safety_stock, current_stock=current_stock, on_order=on_order, backorders=backorders,
                policy='Target stock = demand over lead time + review period + safety stock; order = max(target - inventory position, 0)')
