// Route Dashboard — phân quyền theo vai trò cho từng nhóm thống kê
import express from "express";
import DashboardController from "../controllers/DashboardController.js";
import { authenticate, authorize } from "../middlewares/auth.js";

const router = express.Router();

// Tất cả route dashboard yêu cầu đăng nhập
router.use(authenticate);

// Thống kê doanh thu & báo cáo xuất hàng (ADMIN, SALE)
router.get(
  "/sales",
  authorize("ADMIN", "SALE"),
  DashboardController.getSalesStats,
);
router.get(
  "/sales/report",
  authorize("ADMIN", "SALE"),
  DashboardController.getSalesReport,
);

// Thống kê đơn hàng (ADMIN, SALE)
router.get(
  "/orders",
  authorize("ADMIN", "SALE"),
  DashboardController.getOrderStats,
);

// Top sản phẩm bán chạy (ADMIN, SALE)
router.get(
  "/products/top",
  authorize("ADMIN", "SALE"),
  DashboardController.getTopProducts,
);

// Sản phẩm tồn kho thấp (ADMIN, WAREHOUSE)
router.get(
  "/products/low-stock",
  authorize("ADMIN", "WAREHOUSE"),
  DashboardController.getLowStockProducts,
);

// Thống kê nhân sự (ADMIN, HRM)
router.get("/hr", authorize("ADMIN", "HRM"), DashboardController.getHrStats);

// Thống kê lương (ADMIN, HRM)
router.get(
  "/payroll",
  authorize("ADMIN", "HRM"),
  DashboardController.getPayrollStats,
);

// Tổng quan toàn hệ thống (chỉ ADMIN)
router.get("/overview", authorize("ADMIN"), DashboardController.getOverview);

export default router;
