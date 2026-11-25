const express = require("express");
const router = express.Router();
const authController = require("../controllers/authController");

router.post("/login", authController.login);

const upload = require("../middleware/upload");
const { verifyToken } = require("../middleware/authMiddleware");
router.get("/me", verifyToken, authController.me);
router.post("/logout", verifyToken, authController.logout);
router.post(
  "/profile-image",
  verifyToken,
  upload.single("image"),
  authController.uploadProfileImage,
);
module.exports = router;
