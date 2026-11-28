import express from "express";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import "../config/env.js";
import { authenticate, authorize } from "../middlewares/auth.js";

// __dirname cho ES module
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

const BACKEND_ROOT = path.resolve(__dirname, "../..");
const DEFAULT_UPLOAD_PATH = path.resolve(
  BACKEND_ROOT,
  "../cfFrontend/frontend/asset/img/products",
);
const configuredUploadPath = process.env.ABSOLUTE_UPLOAD_PATH?.trim();

// Hỗ trợ cả đường dẫn tương đối (từ cfBackend root) và đường dẫn tuyệt đối khi override qua env
export const ABSOLUTE_UPLOAD_PATH = configuredUploadPath
  ? path.isAbsolute(configuredUploadPath)
    ? configuredUploadPath
    : path.resolve(BACKEND_ROOT, configuredUploadPath)
  : DEFAULT_UPLOAD_PATH;

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);
const ALLOWED_IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

// Tạo thư mục nếu chưa tồn tại
if (!fs.existsSync(ABSOLUTE_UPLOAD_PATH)) {
  fs.mkdirSync(ABSOLUTE_UPLOAD_PATH, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, ABSOLUTE_UPLOAD_PATH);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXTS.has(ext) ? ext : ".png";
    const fileName = `${Date.now()}${safeExt}`;
    cb(null, fileName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(file.mimetype) || !ALLOWED_IMAGE_EXTS.has(ext)) {
      const error = new Error(
        "Chỉ cho phép tải lên ảnh định dạng JPG, PNG, WEBP hoặc GIF",
      );
      error.statusCode = 400;
      return cb(error);
    }
    cb(null, true);
  },
});

// API upload file (chỉ Admin/Kho được phép tải ảnh sản phẩm)
router.post(
  "/upload-image",
  authenticate,
  authorize("ADMIN", "WAREHOUSE"),
  (req, res, next) => {
    upload.single("image")(req, res, (err) => {
      if (err) {
        return res.status(err.statusCode || 400).json({
          success: false,
          message:
            err.code === "LIMIT_FILE_SIZE"
              ? "Kích thước ảnh vượt quá giới hạn 5MB"
              : err.message || "Không thể tải ảnh lên",
        });
      }

      if (!req.file) {
        return res
          .status(400)
          .json({ success: false, message: "No file uploaded" });
      }

      return res.json({
        message: "Upload thành công",
        fileName: req.file.filename,
        path: `/asset/img/products/${req.file.filename}`,
        absolutePath: path.join(ABSOLUTE_UPLOAD_PATH, req.file.filename),
      });
    });
  },
);

export default router;
