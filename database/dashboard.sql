-- Daily last-observed stock per product. No FK: deleting a product must preserve its history.
CREATE TABLE IF NOT EXISTS public.inventory_snapshots (
    product_id INT NOT NULL,
    snapshot_date DATE NOT NULL,
    quantity INT NOT NULL CHECK (quantity >= 0),
    PRIMARY KEY (product_id, snapshot_date)
);
ALTER TABLE public.inventory_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_snapshots FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.capture_inventory_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        INSERT INTO public.inventory_snapshots(product_id, snapshot_date, quantity)
        VALUES (OLD.product_id, (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date, 0)
        ON CONFLICT (product_id, snapshot_date) DO UPDATE SET quantity = EXCLUDED.quantity;
        RETURN OLD;
    END IF;
    INSERT INTO public.inventory_snapshots(product_id, snapshot_date, quantity)
    VALUES (NEW.product_id, (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date, NEW.quantity_in_stock)
    ON CONFLICT (product_id, snapshot_date) DO UPDATE SET quantity = EXCLUDED.quantity;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.capture_inventory_snapshot() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS inventory_snapshot ON public.inventory;
CREATE TRIGGER inventory_snapshot AFTER INSERT OR UPDATE OR DELETE ON public.inventory
FOR EACH ROW EXECUTE FUNCTION public.capture_inventory_snapshot();

INSERT INTO public.inventory_snapshots(product_id, snapshot_date, quantity)
SELECT product_id, (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date, quantity_in_stock
FROM public.inventory
ON CONFLICT (product_id, snapshot_date) DO NOTHING;
