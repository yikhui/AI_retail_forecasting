const db = require('../config/db');

// GET /api/products
exports.getProducts = async (req, res) => {
    try {
        const { search, category, minPrice, maxPrice, supplierFilter, page = 1, limit = 10 } = req.query;
        const pageNumber = Number(page);
        const pageSize = Number(limit);
        if (!Number.isInteger(pageNumber) || pageNumber < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
            return res.status(400).json({ message: 'page must be positive and limit must be between 1 and 100' });
        }
        const offset = (pageNumber - 1) * pageSize;
        let conditions = 'WHERE 1=1';
        const filterParams = [];
        const bind = value => { filterParams.push(value); return '$' + filterParams.length; };
        if (search) {
            const param = bind('%' + search + '%');
            conditions += ' AND (p.name ILIKE ' + param + ' OR p.brand ILIKE ' + param + ')';
        }
        if (category) conditions += ' AND p.category = ' + bind(category);
        for (const [value, operator] of [[minPrice, '>='], [maxPrice, '<=']]) {
            if (value !== undefined && value !== '') {
                if (!Number.isFinite(Number(value))) return res.status(400).json({ message: 'Price filters must be numeric' });
                conditions += ' AND p.price ' + operator + ' ' + bind(Number(value));
            }
        }
        if (supplierFilter) conditions += ' AND p.supplier ILIKE ' + bind('%' + supplierFilter + '%');

        const dataQuery = `
            SELECT p.id, p.name as product_name, p.brand, p.category, p.description,
                   p.price as unit_price, p.supplier, p.image_url,
                   i.quantity_in_stock as current_stock, i.minimum_stock, i.last_restock_date
            FROM products p
            LEFT JOIN inventory i ON p.id = i.product_id
            ${conditions}
            ORDER BY p.id DESC
            LIMIT $${filterParams.length + 1} OFFSET $${filterParams.length + 2}
        `;

        const countQuery = `
            SELECT COUNT(*) as total FROM products p ${conditions}
        `;

        const { rows } = await db.query(dataQuery, [...filterParams, pageSize, offset]);
        const { rows: countResult } = await db.query(countQuery, filterParams);

        const total = Number(countResult[0].total);

        res.json({
            data: rows,
            pagination: {
                total,
                page: pageNumber,
                limit: pageSize,
                totalPages: Math.ceil(total / pageSize)
            }
        });
    } catch (error) {
        console.error('Error fetching products:', error);
        res.status(500).json({ message: 'Server error fetching products' });
    }
};

// POST /api/products
exports.createProduct = async (req, res) => {
    let connection;
    try {
        connection = await db.connect();
        await connection.query('BEGIN');

        const { product_name, brand, category, unit_price, current_stock, minimum_stock, supplier, last_restock_date } = req.body;
        let image_url = req.body.image_url;

        if (req.file) {
            image_url = `http://localhost:5000/uploads/${req.file.filename}`;
        }

        if (!product_name || !brand || !category || unit_price === undefined) {
            await connection.query('ROLLBACK');
            return res.status(400).json({ message: 'Missing required fields: product_name, brand, category, unit_price' });
        }

        const { rows: productResult } = await connection.query(
            `INSERT INTO products (name, brand, category, price, supplier, image_url) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [product_name, brand, category, unit_price, supplier || null, image_url || null]
        );

        const productId = productResult[0].id;

        await connection.query(
            `INSERT INTO inventory (product_id, quantity_in_stock, minimum_stock, last_restock_date) VALUES ($1, $2, $3, $4)`,
            [
                productId,
                current_stock !== undefined && current_stock !== '' ? parseInt(current_stock) : 0,
                minimum_stock !== undefined && minimum_stock !== '' ? parseInt(minimum_stock) : 10,
                last_restock_date || null
            ]
        );

        await connection.query('COMMIT');
        res.status(201).json({ message: 'Product created successfully', productId });
    } catch (error) {
        if (connection) await connection.query('ROLLBACK');
        console.error('Error creating product:', error);
        res.status(500).json({ message: 'Server error creating product' });
    } finally {
        connection?.release();
    }
};

// PUT /api/products/:id
exports.updateProduct = async (req, res) => {
    let connection;
    try {
        connection = await db.connect();
        await connection.query('BEGIN');

        const { id } = req.params;
        const { product_name, brand, category, unit_price, current_stock, minimum_stock, supplier, last_restock_date } = req.body;
        let image_url = req.body.image_url;

        if (req.file) {
            image_url = `http://localhost:5000/uploads/${req.file.filename}`;
        }

        await connection.query(
            `UPDATE products
             SET name      = COALESCE($1, name),
                 brand     = COALESCE($2, brand),
                 category  = COALESCE($3, category),
                 price     = COALESCE($4, price),
                 supplier  = COALESCE($5, supplier),
                 image_url = COALESCE($6, image_url)
             WHERE id = $7`,
            [
                product_name || null,
                brand || null,
                category || null,
                unit_price !== undefined && unit_price !== '' ? parseFloat(unit_price) : null,
                supplier !== undefined ? supplier : null,
                image_url !== undefined ? image_url : null,
                id
            ]
        );

        await connection.query(
            `UPDATE inventory
             SET quantity_in_stock = COALESCE($1, quantity_in_stock),
                 minimum_stock     = COALESCE($2, minimum_stock),
                 last_restock_date = COALESCE($3, last_restock_date)
             WHERE product_id = $4`,
            [
                current_stock !== undefined && current_stock !== '' ? parseInt(current_stock) : null,
                minimum_stock !== undefined && minimum_stock !== '' ? parseInt(minimum_stock) : null,
                last_restock_date || null,
                id
            ]
        );

        await connection.query('COMMIT');
        res.json({ message: 'Product updated successfully' });
    } catch (error) {
        if (connection) await connection.query('ROLLBACK');
        console.error('Error updating product:', error);
        res.status(500).json({ message: 'Server error updating product' });
    } finally {
        connection?.release();
    }
};

// DELETE /api/products/:id  (Admin only)
exports.deleteProduct = async (req, res) => {
    try {
        const { id } = req.params;
        const result = await db.query(`DELETE FROM products WHERE id = $1`, [id]);

        if (result.rowCount === 0) {
            return res.status(404).json({ message: 'Product not found' });
        }

        res.json({ message: 'Product deleted successfully' });
    } catch (error) {
        console.error('Error deleting product:', error);
        res.status(500).json({ message: 'Server error deleting product' });
    }
};
