import express from "express";
import CouponController from "../controllers/CouponController.js";
import {
  createCouponValidation,
  verifyCouponValidation,
  updateCouponValidation
} from "../middlewares/couponValidation.js";
import { validateResult } from "../middlewares/validator.js";
import { authenticate, authorize } from "../middlewares/auth.js";

const router = express.Router();

// Public route
router.post(
  "/verify",
  verifyCouponValidation,
  validateResult,
  CouponController.verifyCoupon
);

// Authenticated routes (user xem danh sách khuyến mãi hợp lệ; admin/sale xem đầy đủ để quản trị)
const adminAuth = [authenticate, authorize("ADMIN", "SALE")];

router.get("/", authenticate, CouponController.getAllCoupons);

router.post(
  "/add",
  adminAuth,
  createCouponValidation,
  validateResult,
  CouponController.createCoupon
);

router.put(
  "/update/:id",
  adminAuth,
  updateCouponValidation,
  validateResult,
  CouponController.updateCoupon
);

router.delete("/delete/:id", adminAuth, CouponController.deleteCoupon);

export default router;
