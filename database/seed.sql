-- Optional demo data: run once on a fresh database, after schema.sql.
BEGIN;
-- Seed Roles
INSERT INTO roles (name) VALUES 
('Admin'),
('Store Manager');

-- Seed Products (Electrical and Furniture)
INSERT INTO products (sku, name, brand, category, description, price, supplier) VALUES 
-- Electrical
('LG-TV-55', 'Smart 4K TV 55 Inch', 'LG', 'Electrical', '55 inch 4K Ultra HD Smart LED TV', 499.99, 'LG Electronics Inc.'),
('SONY-HEADPHONES', 'Wireless Noise-Canceling Headphones', 'Sony', 'Electrical', 'Premium over-ear headphones with 30-hour battery life', 199.99, 'Sony Audio Dist.'),
('MIDEA-MICROWAVE', 'Microwave Oven 1000W', 'Midea', 'Electrical', 'Stainless steel microwave with 10 power levels', 89.50, 'Midea Appliances'),

-- Furniture
('HM-OFFICE-CHAIR', 'Ergonomic Office Chair', 'Herman Miller', 'Furniture', 'Adjustable office chair with lumbar support and mesh back', 149.99, 'Office Comforts Ltd.'),
('IKEA-L-SOFA', 'Modern L-Shaped Sofa', 'IKEA', 'Furniture', 'Gray fabric L-shaped sectional sofa with chaise', 899.00, 'IKEA Distributors'),
('ASHLEY-DINING-TABLE', 'Solid Wood Dining Table', 'Ashley Furniture', 'Furniture', '6-seater solid oak dining table with rustic finish', 350.00, 'Ashley Wholesale'),
('LG-OLED-65', '65 Inch OLED TV', 'LG', 'Electrical', 'Premium OLED television', 4999.00, 'LG Electronics'),
('SHARP-FRIDGE', 'Refrigerator', 'Sharp', 'Electrical', 'Family refrigerator', 1799.00, 'Sharp'),
('MIDEA-AC', 'Air Conditioner', 'Midea', 'Electrical', 'Split air conditioner', 1399.00, 'Midea'),
('HISENSE-SMART-TV', 'Smart TV', 'Hisense', 'Electrical', 'Smart television', 1999.00, 'Hisense'),
('IKEA-BEDROOM-SET', 'Bedroom Set', 'IKEA', 'Furniture', 'Bedroom furniture set', 3499.00, 'IKEA'),
('IKEA-WARDROBE', 'Wardrobe', 'IKEA', 'Furniture', 'Storage wardrobe', 1899.00, 'IKEA'),
('ASHLEY-BOOKSHELF', 'Bookshelf', 'Ashley Furniture', 'Furniture', 'Wooden bookshelf', 1199.00, 'Ashley'),
('ASHLEY-RECLINER', 'Recliner', 'Ashley Furniture', 'Furniture', 'Reclining armchair', 2299.00, 'Ashley');

-- Seed Initial Inventory
INSERT INTO inventory (product_id, quantity_in_stock, minimum_stock, last_restock_date) VALUES 
(1, 45, 10, '2023-10-01'),
(2, 120, 20, '2023-10-15'),
(3, 30, 15, '2023-09-28'),
(4, 85, 10, '2023-10-10'),
(5, 12, 5, '2023-08-20'),
(6, 20, 5, '2023-09-05');

INSERT INTO inventory (product_id, quantity_in_stock, minimum_stock)
SELECT id, 20, 5 FROM products WHERE id BETWEEN 7 AND 14;
COMMIT;
