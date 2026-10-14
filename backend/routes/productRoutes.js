const express = require('express');
const router = express.Router();
const productController = require('../controllers/productController');
const { verifyToken, authorizeRole } = require('../middleware/authMiddleware');
const upload = require('../middleware/upload');

// All product routes require valid JWT token
router.use(verifyToken);
router.use(authorizeRole('Admin', 'Store Manager'));

// Standard endpoints
router.get('/', productController.getProducts);
router.post('/', upload.single('image'), productController.createProduct);
router.put('/:id', upload.single('image'), productController.updateProduct);

// Delete endpoint restricted to Admin role only
router.delete('/:id', authorizeRole('Admin'), productController.deleteProduct);

module.exports = router;
