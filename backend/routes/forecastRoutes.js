const express = require("express");
const router = express.Router();
const forecastController = require("../controllers/forecastController");
const { verifyToken, authorizeRole } = require("../middleware/authMiddleware");

router.use(verifyToken);
router.use(authorizeRole("Admin", "Store Manager"));

// AI service health check
router.get("/ai-health", forecastController.checkAiHealth);

// Train model (Admin only)
router.post("/train", authorizeRole("Admin"), forecastController.trainModel);

// Get last training metrics
router.get("/metrics", authorizeRole("Admin"), forecastController.getMetrics);
router.get(
  "/operational/models",
  forecastController.benchmarkProxy("/operational/models"),
);
router.post(
  "/operational/train",
  authorizeRole("Admin"),
  forecastController.benchmarkProxy("/operational/train"),
);
router.post(
  "/operational/activate",
  authorizeRole("Admin"),
  forecastController.benchmarkProxy("/operational/activate"),
);
router.post("/operational/predict", forecastController.operationalPredict);
router.get("/recommendations", forecastController.getRecommendations);
router.get(
  "/models/metrics",
  authorizeRole("Admin"),
  forecastController.benchmarkProxy("/models/metrics"),
);
router.get(
  "/models/compare",
  authorizeRole("Admin"),
  forecastController.benchmarkProxy("/models/compare"),
);
router.get(
  "/models/dataset",
  authorizeRole("Admin"),
  forecastController.benchmarkProxy("/models/dataset"),
);
router.get(
  "/models/series",
  authorizeRole("Admin"),
  forecastController.benchmarkProxy("/models/series"),
);
router.get(
  "/models/jobs/:jobId",
  authorizeRole("Admin"),
  forecastController.benchmarkProxy("/models/jobs"),
);
router.post(
  "/models/replenishment/compare",
  authorizeRole("Admin"),
  forecastController.benchmarkProxy("/models/replenishment/compare"),
);

// Generate prediction for a product
router.post("/predict", forecastController.predictForecast);

// Get saved forecast results from DB
router.get("/results", forecastController.getForecastResults);

// Get historical sales for a product (for chart)
router.get("/sales-history", forecastController.getSalesHistory);

module.exports = router;
