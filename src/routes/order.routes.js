import express from "express";
import OrderController from "../controllers/OrderController.js";
import {
  createOrderValidation,
  rePaymentOrderValidation,
  updateOrderStatusValidation,
} from "../middlewares/orderValidation.js";
import { validateResult } from "../middlewares/validator.js";
import { authenticate, authorize } from "../middlewares/auth.js";

const router = express.Router();

// User routes
router.post(
  "/add",
  authenticate,
  createOrderValidation,
  validateResult,
  OrderController.createOrder,
);

router.get("/", authenticate, OrderController.getOrders);

router.get("/:id", authenticate, OrderController.getOrderById);

router.put("/:id/cancel", authenticate, OrderController.cancelOrder);

router.put(
  "/:id/confirm-received",
  authenticate,
  OrderController.confirmReceived,
);

router.post(
  "/re-payment",
  authenticate,
  rePaymentOrderValidation,
  validateResult,
  OrderController.rePaymentOrder,
);

// Admin routes
router.get(
  "/admin/all",
  authenticate,
  authorize("ADMIN", "SALE"),
  OrderController.getAllOrders,
);

router.put(
  "/:id/status",
  authenticate,
  authorize("ADMIN", "SALE"),
  updateOrderStatusValidation,
  validateResult,
  OrderController.updateOrderStatus,
);

export default router;
