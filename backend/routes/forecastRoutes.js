const express = require('express');
const router = express.Router();
const forecastController = require('../controllers/forecastController');
const { verifyToken, authorizeRole } = require('../middleware/authMiddleware');

// All forecast routes require authentication
router.use(verifyToken);
router.use(authorizeRole('Admin', 'Store Manager'));

// AI service health check
router.get('/ai-health', forecastController.checkAiHealth);

// Train model (Admin only)
router.post('/train', authorizeRole('Admin'), forecastController.trainModel);

// Get last training metrics
router.get('/metrics', forecastController.getMetrics);

// Generate prediction for a product
router.post('/predict', forecastController.predictForecast);

// Get saved forecast results from DB
router.get('/results', forecastController.getForecastResults);

// Get historical sales for a product (for chart)
router.get('/sales-history', forecastController.getSalesHistory);

module.exports = router;
