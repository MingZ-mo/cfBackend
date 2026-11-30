import "./config/env.js";
import express from "express";
import cors from "cors";
import { pool } from "./config/db.js";
import { errorHandler } from "./middlewares/errorHandler.js";
import authRoutes from "./routes/auth.routes.js";
import { userRouter, adminUserRouter } from "./routes/user.routes.js";
import productRoutes from "./routes/product.routes.js";
import categoryRoutes from "./routes/category.routes.js";
import cartRoutes from "./routes/cart.routes.js";
import orderRoutes from "./routes/order.routes.js";
import inventoryRoutes from "./routes/inventory.routes.js";
import supplierRoutes from "./routes/supplier.routes.js";
import couponRoutes from "./routes/coupon.routes.js";
import importRoutes from "./routes/import.routes.js";
import receiptRoutes from "./routes/receipt.routes.js";
import variantRoutes from "./routes/variant.routes.js";
import uploadRoutes, { ABSOLUTE_UPLOAD_PATH } from "./routes/upload.routes.js";
import paymentRoutes from "./routes/payment.routes.js";
import departmentRoutes from "./routes/department.routes.js";
import positionRoutes from "./routes/position.routes.js";
import employeeRoutes from "./routes/employee.routes.js";
import leaveTypeRoutes from "./routes/leaveType.routes.js";
import leaveRequestRoutes from "./routes/leaveRequest.routes.js";
import resignationRequestRoutes from "./routes/resignationRequest.routes.js";
import attendanceRoutes from "./routes/attendance.routes.js";
import payrollPeriodRoutes from "./routes/payrollPeriod.routes.js";
import payrollRoutes from "./routes/payroll.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import addressRoutes from "./routes/address.routes.js";
import { startCleanupJobs, stopCleanupJobs } from "./jobs/cleanupJob.js";

const app = express();
app.disable("x-powered-by");

// Basic security headers
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
});

// Middleware
const rawFrontendUrls = process.env.FRONTEND_URL || "http://localhost:5173";
const parsedOrigins = rawFrontendUrls
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);
const allowedOrigins =
  parsedOrigins.length > 0 ? parsedOrigins : ["http://localhost:5173"];

app.use(
  cors({
    origin(origin, callback) {
      // Cho phép request không có Origin header (curl, Postman, server-to-server, VNPay IPN)
      if (!origin) {
        return callback(null, true);
      }

      const normalizedOrigin = origin.replace(/\/+$/, "");
      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }

      const corsError = new Error("Origin không được phép bởi chính sách CORS");
      corsError.statusCode = 403;
      return callback(corsError);
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: "1mb" }));

app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Serve uploaded product images statically under /asset/img/products
app.use("/asset/img/products", express.static(ABSOLUTE_UPLOAD_PATH));

// Auth routes (login, register, refresh, logout, sessions, đổi mật khẩu)
app.use("/api/v1/auth", authRoutes);

// User self-service routes (GET /users/me, PATCH /users/me)
app.use("/api/v1/users", userRouter);

// Admin user management routes (CRUD /admin/users)
app.use("/api/v1/admin/users", adminUserRouter);

app.use("/api/v1/product", productRoutes);
app.use("/api/v1/category", categoryRoutes);
app.use("/api/v1/cart", cartRoutes);
app.use("/api/v1/orders", orderRoutes);
app.use("/api/v1/inventory", inventoryRoutes);
app.use("/api/v1/suppliers", supplierRoutes);
app.use("/api/v1/coupons", couponRoutes);
app.use("/api/v1/imports", importRoutes);
app.use("/api/v1/receipts", receiptRoutes);
app.use("/api/v1/variants", variantRoutes);
app.use("/api/v1/uploads", uploadRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1/departments", departmentRoutes);
app.use("/api/v1/positions", positionRoutes);
app.use("/api/v1/employees", employeeRoutes);
app.use("/api/v1/leave-types", leaveTypeRoutes);
app.use("/api/v1/leave-requests", leaveRequestRoutes);
app.use("/api/v1/resignation-requests", resignationRequestRoutes);
app.use("/api/v1/attendance", attendanceRoutes);
app.use("/api/v1/payroll-periods", payrollPeriodRoutes);
app.use("/api/v1/payrolls", payrollRoutes);
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/v1/addresses", addressRoutes);
// Routes
app.get("/", (req, res) => {
  res.json({ message: "Coffee Shop API" });
});

app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", db: "up" });
  } catch (error) {
    res.status(503).json({ status: "error", db: "down" });
  }
});

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: "Endpoint không tồn tại",
    message: `Không tìm thấy ${req.method} ${req.originalUrl}`,
  });
});

// Error handler (ẩn stack trace và chuẩn hóa JSON error)
app.use(errorHandler);

const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => {
  console.log(`Server đang chạy trên cổng ${PORT}`);
  startCleanupJobs();
});

const shutdown = (signal) => {
  console.log(`[Server] Nhận tín hiệu ${signal}, đang dừng server...`);
  stopCleanupJobs();
  server.close(async () => {
    try {
      await pool.end();
    } catch (err) {
      console.error("[Server] Lỗi đóng pool MySQL:", err);
    } finally {
      process.exit(0);
    }
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
