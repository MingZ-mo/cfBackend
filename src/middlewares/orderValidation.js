import { body } from "express-validator";
import {
  normalizePhoneNumber,
  VIETNAM_PHONE_ERROR_MESSAGE,
  VIETNAM_PHONE_REGEX,
} from "../utils/phone.js";

export const createOrderValidation = [
  body("cartItems")
    .isArray({ min: 1 })
    .withMessage("Danh sách sản phẩm phải là mảng và không được rỗng"),

  body("cartItems.*.cartItemId")
    .isInt({ min: 1 })
    .withMessage("ID cart item không hợp lệ"),

  body("cartItems.*.productId")
    .isInt({ min: 1 })
    .withMessage("ID sản phẩm không hợp lệ"),

  body("cartItems.*.variantId")
    .optional({ nullable: true })
    .isInt({ min: 1 })
    .withMessage("ID biến thể không hợp lệ"),

  body("cartItems.*.quantity")
    .isInt({ min: 1 })
    .withMessage("Số lượng phải là số nguyên dương"),

  body("shipAddress")
    .optional({ nullable: true })
    .isString()
    .withMessage("Địa chỉ giao hàng không hợp lệ"),

  body("couponId")
    .optional({ nullable: true })
    .isInt({ min: 1 })
    .withMessage("Mã giảm giá không hợp lệ"),

  body("paymentMethodCode")
    .optional()
    .isIn(["COD", "VNPAY"])
    .withMessage("Phương thức thanh toán không hợp lệ (COD, VNPAY)"),

  body("addressId")
    .optional({ nullable: true })
    .isInt({ min: 1 })
    .withMessage("ID địa chỉ không hợp lệ"),

  body("address_id")
    .optional({ nullable: true })
    .isInt({ min: 1 })
    .withMessage("ID địa chỉ không hợp lệ"),

  body("newAddress.receiverName")
    .if((value, { req }) => req.body?.newAddress != null)
    .trim()
    .notEmpty()
    .withMessage("Họ tên người nhận không được để trống")
    .isLength({ min: 2, max: 100 })
    .withMessage("Họ tên người nhận phải từ 2 đến 100 ký tự"),

  body("newAddress.phoneNumber")
    .if((value, { req }) => req.body?.newAddress != null)
    .customSanitizer(normalizePhoneNumber)
    .notEmpty()
    .withMessage("Số điện thoại người nhận không được để trống")
    .matches(VIETNAM_PHONE_REGEX)
    .withMessage(VIETNAM_PHONE_ERROR_MESSAGE),

  body("newAddress.fullAddress")
    .if((value, { req }) => req.body?.newAddress != null)
    .trim()
    .notEmpty()
    .withMessage("Địa chỉ giao hàng mới không được để trống"),

  body("receiverPhone")
    .optional({ nullable: true })
    .customSanitizer(normalizePhoneNumber)
    .matches(VIETNAM_PHONE_REGEX)
    .withMessage(VIETNAM_PHONE_ERROR_MESSAGE),
];

export const updateOrderStatusValidation = [
  body("status")
    .notEmpty()
    .withMessage("Trạng thái đơn hàng không được để trống")
    .isIn(["PENDING", "PAID", "SHIPPING", "COMPLETED", "CANCELLED"])
    .withMessage("Trạng thái đơn hàng không hợp lệ"),
];

export const rePaymentOrderValidation = [
  body("orderId").isInt({ min: 1 }).withMessage("ID đơn hàng không hợp lệ"),
  body("paymentMethodCode")
    .optional()
    .isIn(["VNPAY"])
    .withMessage("Chỉ hỗ trợ thanh toán lại qua VNPAY"),
];
