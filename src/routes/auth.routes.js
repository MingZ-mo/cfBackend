import express from "express";
import * as AuthController from "../controllers/AuthController.js";
import { authenticate } from "../middlewares/auth.js";
import {
  checkLoginRateLimit,
  createIpRateLimiter,
} from "../middlewares/rateLimiter.js";
import {
  registerValidation,
  loginValidation,
  refreshTokenValidation,
  updateProfileValidation,
  changePasswordValidation,
  forgotPasswordValidation,
  resetPasswordValidation,
} from "../middlewares/authValidation.js";

const router = express.Router();
const normalizeIdentifierKey = (req) =>
  String(req.body?.username || req.body?.email || "")
    .trim()
    .toLowerCase();

// Giới hạn theo từng tài khoản/email trên cùng IP để đổi sang tài khoản khác không bị chặn chéo
const forgotPasswordAccountRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  prefix: "forgot-pwd-acct",
  keyGenerator: (req, clientIp) =>
    `${clientIp}:${normalizeIdentifierKey(req) || "anonymous"}`,
  message:
    "Bạn đã gửi quá nhiều yêu cầu đặt lại mật khẩu cho tài khoản này, vui lòng thử lại sau.",
});

// Giới hạn trần theo IP để chống spam hàng loạt qua nhiều email khác nhau
const forgotPasswordIpRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  prefix: "forgot-pwd-ip",
  message:
    "Bạn đã gửi quá nhiều yêu cầu đặt lại mật khẩu, vui lòng thử lại sau.",
});

// Tách riêng bucket của /reset-password khỏi /forgot-password
const resetPasswordTokenRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 8,
  prefix: "reset-pwd-tok",
  keyGenerator: (req, clientIp) => {
    const otp = String(req.body?.otp || "").trim();
    if (otp) {
      return `${clientIp}:otp:${normalizeIdentifierKey(req) || "missing"}`;
    }
    return `${clientIp}:tok:${String(req.body?.token || "").trim().slice(0, 16) || "missing"}`;
  },
  message:
    "Bạn đã thử đặt lại mật khẩu quá nhiều lần, vui lòng kiểm tra lại hoặc yêu cầu mã mới.",
});

const resetPasswordIpRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  prefix: "reset-pwd-ip",
  message:
    "Bạn đã thử đặt lại mật khẩu quá nhiều lần, vui lòng thử lại sau.",
});

// ============================================
// PUBLIC ROUTES (Không cần authentication)
// ============================================

/**
 * POST /auth/register
 * Đăng ký tài khoản mới
 */
router.post("/register", registerValidation, AuthController.register);

/**
 * POST /auth/login
 * Đăng nhập với email/username + password
 * Response: user, accessToken, refreshToken
 */
router.post(
  "/login",
  checkLoginRateLimit,
  loginValidation,
  AuthController.login,
);

/**
 * POST /auth/refresh
 * Refresh access token bằng refresh token
 * Body: { refreshToken }
 * Response: accessToken, refreshToken (mới)
 */
router.post("/refresh", refreshTokenValidation, AuthController.refreshToken);

/**
 * POST /auth/forgot-password
 * Gửi liên kết đặt lại mật khẩu qua email (token dùng 1 lần, hiệu lực 15 phút)
 * Body: { username }
 */
router.post(
  "/forgot-password",
  forgotPasswordValidation,
  forgotPasswordAccountRateLimiter,
  forgotPasswordIpRateLimiter,
  AuthController.forgotPassword,
);

/**
 * POST /auth/reset-password
 * Đặt lại mật khẩu bằng token nhận qua email
 * Body: { token, newPassword, confirmPassword }
 */
router.post(
  "/reset-password",
  resetPasswordValidation,
  resetPasswordTokenRateLimiter,
  resetPasswordIpRateLimiter,
  AuthController.resetPassword,
);

// ============================================
// PROTECTED ROUTES (Yêu cầu authentication)
// ============================================

/**
 * POST /auth/logout
 * Đăng xuất (revoke session hiện tại)
 * Header: Authorization: Bearer {accessToken}
 */
router.post("/logout", authenticate, AuthController.logout);

/**
 * POST /auth/logout-all
 * Đăng xuất khỏi tất cả thiết bị
 * Body: { keepCurrent: true/false } - true = giữ session hiện tại
 * Header: Authorization: Bearer {accessToken}
 */
router.post("/logout-all", authenticate, AuthController.logoutAllDevices);

/**
 * GET /auth/me
 * Lấy thông tin profile của user hiện tại (bao gồm role)
 * Header: Authorization: Bearer {accessToken}
 */
router.get("/me", authenticate, AuthController.getMe);

/**
 * PATCH /auth/me/profile
 * Cập nhật profile: name, phoneNumber, username, avatarUrl
 * Header: Authorization: Bearer {accessToken}
 */
router.patch(
  "/me/profile",
  authenticate,
  updateProfileValidation,
  AuthController.updateMyProfile,
);

/**
 * PATCH /auth/me/password
 * Đổi mật khẩu
 * Body: { currentPassword, newPassword, confirmPassword }
 * Header: Authorization: Bearer {accessToken}
 */
router.patch(
  "/me/password",
  authenticate,
  changePasswordValidation,
  AuthController.changeMyPassword,
);

/**
 * GET /auth/sessions
 * Lấy danh sách sessions (thiết bị đã đăng nhập)
 * Header: Authorization: Bearer {accessToken}
 */
router.get("/sessions", authenticate, AuthController.getSessions);

/**
 * DELETE /auth/sessions/:sessionId
 * Revoke session cụ thể (logout thiết bị khác)
 * Header: Authorization: Bearer {accessToken}
 */
router.delete(
  "/sessions/:sessionId",
  authenticate,
  AuthController.revokeSession,
);

export default router;
