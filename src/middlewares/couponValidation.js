import { body } from "express-validator";

const normalizeCouponCode = (value) =>
  typeof value === "string" ? value.trim().toUpperCase() : value;

export const createCouponValidation = [
  body("code")
    .customSanitizer(normalizeCouponCode)
    .notEmpty()
    .withMessage("Mã giảm giá không được để trống")
    .isString()
    .withMessage("Mã giảm giá phải là chuỗi")
    .matches(/^[A-Z0-9-]+$/)
    .withMessage("Mã giảm giá chỉ chấp nhận chữ in hoa, số và dấu gạch ngang")
    .isLength({ min: 3, max: 20 })
    .withMessage("Mã giảm giá phải từ 3-20 ký tự"),

  body("discountPercent")
    .notEmpty()
    .withMessage("Phần trăm giảm giá không được để trống")
    .isFloat({ min: 0.1, max: 100 })
    .withMessage("Phần trăm giảm giá phải từ 0.1 đến 100"),

  body("validFrom")
    .notEmpty()
    .withMessage("Ngày bắt đầu không được để trống")
    .isISO8601()
    .withMessage("Ngày bắt đầu không hợp lệ")
    .toDate(),

  body("validUntil")
    .notEmpty()
    .withMessage("Ngày kết thúc không được để trống")
    .isISO8601()
    .withMessage("Ngày kết thúc không hợp lệ")
    .toDate(),

  body("usageLimit")
    .optional({ nullable: true })
    .custom((value) => {
      if (value === "" || value === null || value === undefined) return true;
      const num = Number(value);
      if (!Number.isInteger(num) || num < 0) {
        throw new Error("Giới hạn lượt sử dụng phải là số nguyên không âm");
      }
      return true;
    }),

  body("isActive")
    .optional()
    .isBoolean()
    .withMessage("Trạng thái isActive phải là boolean"),
];

export const updateCouponValidation = [
  body("code")
    .optional()
    .customSanitizer(normalizeCouponCode)
    .isString()
    .withMessage("Mã giảm giá phải là chuỗi")
    .matches(/^[A-Z0-9-]+$/)
    .withMessage("Mã giảm giá chỉ chấp nhận chữ in hoa, số và dấu gạch ngang")
    .isLength({ min: 3, max: 20 })
    .withMessage("Mã giảm giá phải từ 3-20 ký tự"),
  body("discountPercent")
    .optional()
    .isFloat({ min: 0.1, max: 100 })
    .withMessage("Phần trăm giảm giá phải từ 0.1 đến 100"),
  body("validFrom")
    .optional()
    .isISO8601()
    .withMessage("Ngày bắt đầu không hợp lệ")
    .toDate(),
  body("validUntil")
    .optional()
    .isISO8601()
    .withMessage("Ngày kết thúc không hợp lệ")
    .toDate(),
  body("usageLimit")
    .optional({ nullable: true })
    .custom((value) => {
      if (value === "" || value === null || value === undefined) return true;
      const num = Number(value);
      if (!Number.isInteger(num) || num < 0) {
        throw new Error("Giới hạn lượt sử dụng phải là số nguyên không âm");
      }
      return true;
    }),
  body("isActive")
    .optional()
    .isBoolean()
    .withMessage("Trạng thái isActive phải là boolean"),
];

export const verifyCouponValidation = [
  body("code")
    .customSanitizer(normalizeCouponCode)
    .notEmpty()
    .withMessage("Mã giảm giá không được để trống")
    .isString()
    .withMessage("Mã giảm giá phải là chuỗi")
    .matches(/^[A-Z0-9-]+$/)
    .withMessage("Mã giảm giá chỉ chấp nhận chữ in hoa, số và dấu gạch ngang"),
];
