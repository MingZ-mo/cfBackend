import { body } from "express-validator";

/**
 * Validation cho register
 */
export const registerValidation = [
  body("name")
    .trim()
    .notEmpty()
    .withMessage("Tên không được để trống")
    .isLength({ min: 2, max: 100 })
    .withMessage("Tên phải có từ 2-100 ký tự"),

  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email không được để trống")
    .isEmail()
    .withMessage("Email không hợp lệ")
    .normalizeEmail(),

  body("username")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 3, max: 50 })
    .withMessage("Username phải có từ 3-50 ký tự")
    .matches(/^[a-zA-Z0-9_]+$/)
    .withMessage("Username chỉ chứa chữ cái, số và dấu gạch dưới"),

  body("password")
    .trim()
    .notEmpty()
    .withMessage("Mật khẩu không được để trống")
    .isLength({ min: 6, max: 50 })
    .withMessage("Mật khẩu phải có từ 6-50 ký tự"),

  body("phoneNumber")
    .optional({ nullable: true })
    .trim()
    .isMobilePhone("vi-VN")
    .withMessage("Số điện thoại không hợp lệ"),

  body("avatarUrl")
    .optional({ nullable: true })
    .trim()
    .isURL()
    .withMessage("Avatar URL không hợp lệ"),

  body("address")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 5, max: 500 })
    .withMessage("Địa chỉ phải có từ 5-500 ký tự"),

  body("fullAddress")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 5, max: 500 })
    .withMessage("Địa chỉ phải có từ 5-500 ký tự"),

  body("receiverName")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Tên người nhận phải có từ 2-100 ký tự"),

  body("addressType")
    .optional({ nullable: true })
    .isIn(["home", "office"])
    .withMessage("addressType chỉ nhận home hoặc office"),
];

/**
 * Validation cho login
 */
export const loginValidation = [
  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email/Username không được để trống"),

  body("password")
    .trim()
    .notEmpty()
    .withMessage("Mật khẩu không được để trống"),

  body("deviceId")
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 100 })
    .withMessage("Device ID quá dài"),

  body("deviceName")
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 150 })
    .withMessage("Device name quá dài"),
];

/**
 * Validation cho refresh token
 */
export const refreshTokenValidation = [
  body("refreshToken")
    .trim()
    .notEmpty()
    .withMessage("Refresh token không được để trống"),
];

/**
 * Validation cho update profile
 */
export const updateProfileValidation = [
  body("name")
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Tên phải có từ 2-100 ký tự"),

  body("phoneNumber")
    .optional({ nullable: true })
    .trim()
    .isMobilePhone("vi-VN")
    .withMessage("Số điện thoại không hợp lệ"),

  body("username")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 3, max: 50 })
    .withMessage("Username phải có từ 3-50 ký tự")
    .matches(/^[a-zA-Z0-9_]+$/)
    .withMessage("Username chỉ chứa chữ cái, số và dấu gạch dưới"),

  body("avatarUrl")
    .optional({ nullable: true })
    .trim()
    .isURL()
    .withMessage("Avatar URL không hợp lệ"),

  body("address")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 5, max: 500 })
    .withMessage("Địa chỉ phải có từ 5-500 ký tự"),

  body("fullAddress")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 5, max: 500 })
    .withMessage("Địa chỉ phải có từ 5-500 ký tự"),

  body("receiverName")
    .optional({ nullable: true })
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage("Tên người nhận phải có từ 2-100 ký tự"),

  body("addressType")
    .optional({ nullable: true })
    .isIn(["home", "office"])
    .withMessage("addressType chỉ nhận home hoặc office"),
];

/**
 * Validation cho change password
 */
export const changePasswordValidation = [
  body("currentPassword")
    .trim()
    .notEmpty()
    .withMessage("Mật khẩu hiện tại không được để trống"),

  body("newPassword")
    .trim()
    .notEmpty()
    .withMessage("Mật khẩu mới không được để trống")
    .isLength({ min: 6, max: 50 })
    .withMessage("Mật khẩu mới phải có từ 6-50 ký tự")
    .custom((value, { req }) => {
      if (value === req.body.currentPassword) {
        throw new Error("Mật khẩu mới phải khác mật khẩu hiện tại");
      }
      return true;
    }),

  body("confirmPassword")
    .trim()
    .notEmpty()
    .withMessage("Xác nhận mật khẩu không được để trống")
    .custom((value, { req }) => {
      if (value !== req.body.newPassword) {
        throw new Error("Xác nhận mật khẩu không khớp");
      }
      return true;
    }),
];

/**
 * Validation cho forgot password (gửi email đặt lại mật khẩu)
 */
export const forgotPasswordValidation = [
  body("username").optional({ values: "undefined" }).trim(),
  body("email").optional({ values: "undefined" }).trim(),
  body().custom((_, { req }) => {
    const identifier = String(
      req.body?.username || req.body?.email || "",
    ).trim();
    if (!identifier) {
      throw new Error("Email hoặc username không được để trống");
    }
    if (identifier.length < 3 || identifier.length > 150) {
      throw new Error("Email hoặc username phải từ 3-150 ký tự");
    }
    return true;
  }),
];

/**
 * Validation cho reset password bằng mã OTP 6 chữ số (hoặc token qua email)
 */
export const resetPasswordValidation = [
  body("username").optional({ values: "undefined" }).trim(),
  body("email").optional({ values: "undefined" }).trim(),
  body("otp").optional({ values: "undefined" }).trim(),
  body("token").optional({ values: "undefined" }).trim(),
  body().custom((_, { req }) => {
    const rawOtp = String(req.body?.otp || "").trim();
    const rawToken = String(req.body?.token || "").trim();

    if (rawOtp) {
      const identifier = String(
        req.body?.username || req.body?.email || "",
      ).trim();
      if (!identifier) {
        throw new Error("Email hoặc username không được để trống");
      }
      if (identifier.length < 3 || identifier.length > 150) {
        throw new Error("Email hoặc username phải từ 3-150 ký tự");
      }
      if (!/^\d{6}$/.test(rawOtp)) {
        throw new Error("Mã OTP phải gồm đúng 6 chữ số");
      }
      return true;
    }

    if (rawToken) {
      if (!/^[a-fA-F0-9]{32,128}$/.test(rawToken)) {
        throw new Error("Token đặt lại mật khẩu không hợp lệ");
      }
      return true;
    }

    throw new Error("Mã OTP đặt lại mật khẩu không được để trống");
  }),

  body("newPassword")
    .trim()
    .notEmpty()
    .withMessage("Mật khẩu mới không được để trống")
    .isLength({ min: 6, max: 50 })
    .withMessage("Mật khẩu mới phải có từ 6-50 ký tự"),

  body("confirmPassword")
    .trim()
    .notEmpty()
    .withMessage("Xác nhận mật khẩu không được để trống")
    .custom((value, { req }) => {
      if (value !== req.body.newPassword) {
        throw new Error("Xác nhận mật khẩu không khớp");
      }
      return true;
    }),
];

