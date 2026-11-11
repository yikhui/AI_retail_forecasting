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
router.post('/receipts', (req, res) => require('../utils/stockTransaction')(req, res));
const csvUpload = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } }).single('file');
router.post('/import', (req, res, next) => csvUpload(req, res, error => error ? res.status(400).json({ message: 'Choose one CSV file up to 2 MB' }) : next()), productController.importProducts);
router.post('/', upload.single('image'), productController.createProduct);
router.put('/:id', upload.single('image'), productController.updateProduct);

// Delete endpoint restricted to Admin role only
router.delete('/:id', authorizeRole('Admin'), productController.deleteProduct);

module.exports = router;
