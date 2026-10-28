-- Preserve existing SKUs. New products must supply their own SKU.
ALTER TABLE products ADD COLUMN IF NOT EXISTS sku VARCHAR(64);
ALTER TABLE products ALTER COLUMN sku DROP DEFAULT;
-- If older products have no SKU, assign their real SKUs before applying NOT NULL.
ALTER TABLE products ALTER COLUMN sku SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS products_sku_key ON products(sku);
