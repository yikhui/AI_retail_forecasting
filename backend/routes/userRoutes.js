const router = require("express").Router();
const { verifyToken, authorizeRole } = require("../middleware/authMiddleware");
const controller = require("../controllers/userController");

// User management is restricted to Admins.
router.use(verifyToken, authorizeRole("Admin"));
router.get("/", controller.getUsers);
router.get("/activity", controller.getActivity);
router.post("/", controller.createUser);
router.put("/:id", controller.updateUser);
router.put("/:id/password", controller.resetPassword);
router.patch("/:id/status", controller.setStatus);
router.delete("/:id", controller.deleteUser);
module.exports = router;
