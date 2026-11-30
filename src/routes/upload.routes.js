import express from "express";
import multer from "multer";
import crypto from "crypto";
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

export function detectImageExtension(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 6) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return ".jpg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return ".png";
  }

  // GIF87a / GIF89a
  const gifHeader = buffer.subarray(0, 6).toString("ascii");
  if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
    return ".gif";
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return ".webp";
  }

  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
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
    upload.single("image")(req, res, async (err) => {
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

      const detectedExt = detectImageExtension(req.file.buffer);
      if (!detectedExt) {
        return res.status(400).json({
          success: false,
          message: "Nội dung file không phải định dạng ảnh hợp lệ",
        });
      }

      const fileName = `${crypto.randomUUID()}${detectedExt}`;
      const destinationPath = path.join(ABSOLUTE_UPLOAD_PATH, fileName);

      try {
        await fs.promises.mkdir(ABSOLUTE_UPLOAD_PATH, { recursive: true });
        await fs.promises.writeFile(destinationPath, req.file.buffer);

        return res.json({
          message: "Upload thành công",
          fileName,
          path: `/asset/img/products/${fileName}`,
        });
      } catch (writeErr) {
        return next(writeErr);
      }
    });
  },
);

export default router;
