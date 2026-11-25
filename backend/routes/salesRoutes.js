const router = require("express").Router();
const multer = require("multer");
const { verifyToken, authorizeRole } = require("../middleware/authMiddleware");
const controller = require("../controllers/salesController");
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 },
  fileFilter(req, file, cb) {
    cb(null, /\.csv$/i.test(file.originalname));
  },
}).single("file");
router.use(verifyToken, authorizeRole("Admin", "Store Manager"));
router.get("/", controller.getSales);
router.post(
  ["/validate", "/import"],
  (req, res, next) =>
    upload(req, res, (error) => {
      if (error)
        return res
          .status(400)
          .json({
            message:
              error.code === "LIMIT_FILE_SIZE"
                ? "CSV must be at most 2 MB"
                : "Upload one CSV in the file field",
          });
      next();
    }),
  controller.uploadSales,
);
module.exports = router;
