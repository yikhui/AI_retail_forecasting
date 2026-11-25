const router = require("express").Router();
const { verifyToken, authorizeRole } = require("../middleware/authMiddleware");
router.use(verifyToken, authorizeRole("Admin", "Store Manager"));
router.get("/", require("../controllers/dashboardController").getDashboard);
module.exports = router;
