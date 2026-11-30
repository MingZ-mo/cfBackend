// Model thống kê Dashboard — chứa các query tổng hợp dữ liệu thực tế từ DB
import { pool } from "../config/db.js";

// Chỉ tính doanh thu / top bán chạy trên đơn đã thu tiền hoặc đang xử lý giao hàng / hoàn tất
const REVENUE_STATUS_SQL = "'PAID', 'SHIPPING', 'COMPLETED'";

function formatLocalDateTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

const DashboardModel = {
  // ==================== SALES ====================

  /**
   * Thống kê doanh thu thực thu theo khoảng thời gian (loại trừ PENDING & CANCELLED)
   */
  async getSalesStats(from, to) {
    const [rows] = await pool.query(
      `SELECT
         COUNT(o.id) AS totalOrders,
         COALESCE(SUM(o.totalAmount), 0) AS totalRevenue,
         COALESCE(AVG(o.totalAmount), 0) AS averageOrderValue
       FROM orders o
       WHERE o.status IN (${REVENUE_STATUS_SQL})
         AND o.orderDate BETWEEN ? AND ?`,
      [from, to],
    );
    return rows[0];
  },

  async getOrderBreakdownInRange(from, to) {
    const [rows] = await pool.query(
      `SELECT
         COUNT(id) AS allOrders,
         COALESCE(SUM(totalAmount), 0) AS grossOrderValue,
         COALESCE(SUM(status = 'PENDING'), 0) AS pendingOrders,
         COALESCE(SUM(status = 'PAID'), 0) AS paidStatusOrders,
         COALESCE(SUM(status = 'SHIPPING'), 0) AS shippingOrders,
         COALESCE(SUM(status = 'COMPLETED'), 0) AS completedOrders,
         COALESCE(SUM(status = 'CANCELLED'), 0) AS cancelledOrders,
         COALESCE(SUM(CASE WHEN status = 'PENDING' THEN totalAmount ELSE 0 END), 0) AS pendingRevenue,
         COALESCE(SUM(CASE WHEN status = 'CANCELLED' THEN totalAmount ELSE 0 END), 0) AS cancelledRevenue
       FROM orders
       WHERE orderDate BETWEEN ? AND ?`,
      [from, to],
    );
    return rows[0];
  },

  async getCogsSummaryInRange(from, to) {
    const [rows] = await pool.query(
      `SELECT
         COALESCE(SUM(oi.quantity * COALESCE(avg_cost.avgCost, 0)), 0) AS totalCOGS,
         MAX(CASE WHEN avg_cost.avgCost IS NOT NULL THEN 1 ELSE 0 END) AS hasCostData
       FROM order_items oi
       JOIN orders o ON o.id = oi.orderId
       LEFT JOIN (
         SELECT product_id_imports AS productId,
                SUM(quantity * unit_price) / NULLIF(SUM(quantity), 0) AS avgCost
         FROM import_details
         GROUP BY product_id_imports
       ) avg_cost ON avg_cost.productId = oi.productId
       WHERE o.status IN (${REVENUE_STATUS_SQL})
         AND o.orderDate BETWEEN ? AND ?`,
      [from, to],
    );
    return rows[0] || { totalCOGS: 0, hasCostData: 0 };
  },

  async getRevenueByDay(from, to) {
    const [rows] = await pool.query(
      `SELECT
         DATE_FORMAT(o.orderDate, '%Y-%m-%d') AS date,
         COUNT(o.id) AS allOrderCount,
         COALESCE(SUM(o.status IN (${REVENUE_STATUS_SQL})), 0) AS orderCount,
         COALESCE(SUM(CASE WHEN o.status IN (${REVENUE_STATUS_SQL}) THEN o.totalAmount ELSE 0 END), 0) AS revenue
       FROM orders o
       WHERE o.orderDate BETWEEN ? AND ?
       GROUP BY DATE_FORMAT(o.orderDate, '%Y-%m-%d')
       ORDER BY date ASC`,
      [from, to],
    );
    return rows.map((row) => ({
      date: row.date,
      orderCount: Number(row.orderCount || 0),
      allOrderCount: Number(row.allOrderCount || 0),
      revenue: Number(row.revenue || 0),
    }));
  },

  async getPaymentMethodBreakdown(from, to) {
    const [rows] = await pool.query(
      `SELECT
         pm.code AS method,
         COUNT(p.payment_id) AS count,
         COALESCE(SUM(p.amount), 0) AS amount
       FROM payments p
       JOIN payment_methods pm ON pm.payment_method_id = p.payment_method_id
       JOIN orders o ON o.id = p.order_id
       WHERE p.status = 'SUCCESS'
         AND o.status IN (${REVENUE_STATUS_SQL})
         AND o.orderDate BETWEEN ? AND ?
       GROUP BY pm.code
       ORDER BY amount DESC`,
      [from, to],
    );
    return rows;
  },

  async getCategoryDistribution() {
    const [rows] = await pool.query(
      `SELECT
         COALESCE(c.id, 0) AS categoryId,
         COALESCE(c.name, 'Chưa phân loại') AS name,
         COUNT(p.id) AS value
       FROM products p
       LEFT JOIN categories c ON c.id = p.categoryId
       WHERE p.isActive = 1
       GROUP BY COALESCE(c.id, 0), COALESCE(c.name, 'Chưa phân loại')
       ORDER BY value DESC`,
    );
    return rows.map((row) => ({
      categoryId: Number(row.categoryId || 0),
      name: row.name,
      value: Number(row.value || 0),
    }));
  },

  async getCustomerSummary() {
    const [rows] = await pool.query(
      `SELECT
         COUNT(u.id) AS totalCustomers
       FROM users u
       JOIN roles r ON r.id = u.roleId
       WHERE u.isActive = 1 AND u.deletedAt IS NULL AND r.code = 'USER'`,
    );
    return rows[0] || { totalCustomers: 0 };
  },

  async getSalesReport({ type, month, quarter, year }) {
    let start;
    let end;
    let buckets = [];

    if (type === "month") {
      const [yearStr, monthStr] = String(month).split("-");
      const y = Number(yearStr) || new Date().getFullYear();
      const mIdx = Math.min(11, Math.max(0, (Number(monthStr) || 1) - 1));
      const daysInMonth = new Date(y, mIdx + 1, 0).getDate();
      start = new Date(y, mIdx, 1, 0, 0, 0);
      end = new Date(y, mIdx, daysInMonth, 23, 59, 59);
      buckets = Array.from({ length: daysInMonth }, (_, idx) => {
        const d = new Date(y, mIdx, idx + 1);
        const pad = (n) => String(n).padStart(2, "0");
        return {
          key: `${y}-${pad(mIdx + 1)}-${pad(idx + 1)}`,
          label: d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }),
        };
      });
    } else if (type === "quarter") {
      const startMonth = (quarter - 1) * 3;
      start = new Date(year, startMonth, 1, 0, 0, 0);
      end = new Date(year, startMonth + 3, 0, 23, 59, 59);
      buckets = Array.from({ length: 3 }, (_, idx) => {
        const m = startMonth + idx + 1;
        return {
          key: `${year}-${String(m).padStart(2, "0")}`,
          label: `Thg ${m}`,
        };
      });
    } else {
      start = new Date(year, 0, 1, 0, 0, 0);
      end = new Date(year, 11, 31, 23, 59, 59);
      buckets = Array.from({ length: 12 }, (_, idx) => ({
        key: `${year}-${String(idx + 1).padStart(2, "0")}`,
        label: `Thg ${idx + 1}`,
      }));
    }

    const groupFormat = type === "month" ? "%Y-%m-%d" : "%Y-%m";
    const [grouped] = await pool.query(
      `SELECT
         DATE_FORMAT(o.orderDate, ?) AS bucketKey,
         COALESCE(SUM(oi.quantity), 0) AS quantity,
         COALESCE(SUM(oi.quantity * oi.unitPrice), 0) AS revenue,
         COALESCE(SUM(oi.quantity * COALESCE(avg_cost.avgCost, 0)), 0) AS totalCost,
         MAX(CASE WHEN avg_cost.avgCost IS NULL THEN 1 ELSE 0 END) AS hasMissingCost
       FROM order_items oi
       JOIN orders o ON o.id = oi.orderId
       LEFT JOIN (
         SELECT product_id_imports AS productId,
                SUM(quantity * unit_price) / NULLIF(SUM(quantity), 0) AS avgCost
         FROM import_details
         GROUP BY product_id_imports
       ) avg_cost ON avg_cost.productId = oi.productId
       WHERE o.status IN (${REVENUE_STATUS_SQL})
         AND o.orderDate BETWEEN ? AND ?
       GROUP BY DATE_FORMAT(o.orderDate, ?)
       ORDER BY bucketKey ASC`,
      [groupFormat, formatLocalDateTime(start), formatLocalDateTime(end), groupFormat],
    );

    const bucketMap = new Map(grouped.map((row) => [row.bucketKey, row]));
    let missingCost = false;

    const rows = buckets.map((bucket) => {
      const data = bucketMap.get(bucket.key);
      if (data?.hasMissingCost) {
        missingCost = true;
      }
      const quantity = Number(data?.quantity || 0);
      const revenue = Number(data?.revenue || 0);
      const totalCost = Number(data?.totalCost || 0);
      return {
        label: bucket.label,
        quantity,
        revenue,
        profit: revenue - totalCost,
      };
    });

    const summary = rows.reduce(
      (acc, row) => ({
        totalQuantity: acc.totalQuantity + row.quantity,
        totalRevenue: acc.totalRevenue + row.revenue,
        totalProfit: acc.totalProfit + row.profit,
      }),
      { totalQuantity: 0, totalRevenue: 0, totalProfit: 0 },
    );

    return { rows, summary, missingCost };
  },

  // ==================== ORDERS ====================

  async getOrderStats() {
    const [rows] = await pool.query(
      `SELECT
         COUNT(id) AS total,
         COALESCE(SUM(status = 'PENDING'), 0) AS pending,
         COALESCE(SUM(status = 'PAID'), 0) AS paid,
         COALESCE(SUM(status = 'SHIPPING'), 0) AS shipping,
         COALESCE(SUM(status = 'COMPLETED'), 0) AS completed,
         COALESCE(SUM(status = 'CANCELLED'), 0) AS cancelled,
         COALESCE(SUM(status = 'PENDING' AND orderDate <= DATE_SUB(NOW(), INTERVAL 24 HOUR)), 0) AS overduePendingCount
       FROM orders`,
    );
    return rows[0];
  },

  async getOverduePendingOrders(hours = 24, limit = 5) {
    const [rows] = await pool.query(
      `SELECT o.id, o.orderDate, o.status, o.totalAmount,
              COALESCE(o.receiverName, u.name) AS customerName
       FROM orders o
       JOIN users u ON u.id = o.userId
       WHERE o.status = 'PENDING'
         AND o.orderDate <= DATE_SUB(NOW(), INTERVAL ? HOUR)
       ORDER BY o.orderDate ASC
       LIMIT ?`,
      [hours, limit],
    );
    return rows;
  },

  async getRecentOrders(limit = 10) {
    const [rows] = await pool.query(
      `SELECT o.id, o.orderDate, o.status, o.totalAmount,
              COALESCE(o.receiverName, u.name) AS customerName, u.email AS customerEmail
       FROM orders o
       JOIN users u ON u.id = o.userId
       ORDER BY o.orderDate DESC
       LIMIT ?`,
      [limit],
    );
    return rows;
  },

  // ==================== PRODUCTS ====================

  async getTopSellingProducts(from, to, limit = 10) {
    const [rows] = await pool.query(
      `SELECT
         p.id, p.name, p.imageUrl, p.price,
         COALESCE(SUM(oi.quantity), 0) AS totalSold,
         COALESCE(SUM(oi.quantity * oi.unitPrice), 0) AS totalRevenue
       FROM order_items oi
       JOIN products p ON p.id = oi.productId
       JOIN orders o ON o.id = oi.orderId
       WHERE o.status IN (${REVENUE_STATUS_SQL})
         AND o.orderDate BETWEEN ? AND ?
       GROUP BY p.id
       ORDER BY totalSold DESC, totalRevenue DESC
       LIMIT ?`,
      [from, to, limit],
    );
    return rows.map((row) => ({
      ...row,
      totalSold: Number(row.totalSold || 0),
      totalRevenue: Number(row.totalRevenue || 0),
    }));
  },

  async getLowStockProducts(threshold = 10) {
    const [rows] = await pool.query(
      `SELECT
         p.id, p.name, p.imageUrl, p.price,
         i.quantity AS stock,
         i.quantity AS quantity,
         p.name AS product_name,
         c.name AS categoryName
       FROM inventories i
       JOIN products p ON p.id = i.productId
       LEFT JOIN categories c ON c.id = p.categoryId
       WHERE i.quantity <= ? AND p.isActive = 1
       ORDER BY i.quantity ASC`,
      [threshold],
    );
    return rows;
  },

  // ==================== HR ====================

  async getHrStats() {
    const [empStats] = await pool.query(
      `SELECT
         COUNT(id) AS totalEmployees,
         SUM(status = 'ACTIVE') AS active,
         SUM(status = 'PROBATION') AS probation,
         SUM(status = 'ON_LEAVE') AS onLeave,
         SUM(status = 'RESIGNED') AS resigned,
         SUM(status = 'TERMINATED') AS terminated
       FROM employees`,
    );

    const [deptStats] = await pool.query(
      `SELECT d.name AS department, COUNT(e.id) AS count
       FROM departments d
       LEFT JOIN employees e ON e.department_id = d.id AND e.status IN ('ACTIVE','PROBATION')
       WHERE d.is_active = 1
       GROUP BY d.id
       ORDER BY count DESC`,
    );

    const [leaveStats] = await pool.query(
      `SELECT
         SUM(status = 'PENDING') AS pendingLeaves,
         SUM(status = 'APPROVED') AS approvedLeaves
       FROM leave_requests`,
    );

    const [resignStats] = await pool.query(
      `SELECT COUNT(id) AS pendingResignations
       FROM resignation_requests
       WHERE status = 'PENDING'`,
    );

    return {
      employees: empStats[0],
      byDepartment: deptStats,
      leaves: leaveStats[0],
      resignations: resignStats[0],
    };
  },

  // ==================== PAYROLL ====================

  async getPayrollStats(periodId) {
    let periodQuery;
    let params;

    if (periodId) {
      periodQuery = `SELECT * FROM payroll_periods WHERE id = ?`;
      params = [periodId];
    } else {
      periodQuery = `SELECT * FROM payroll_periods ORDER BY year_no DESC, month_no DESC LIMIT 1`;
      params = [];
    }

    const [periods] = await pool.query(periodQuery, params);
    if (periods.length === 0) return null;

    const period = periods[0];

    const [stats] = await pool.query(
      `SELECT
         COUNT(id) AS employeeCount,
         COALESCE(SUM(gross_salary), 0) AS totalGross,
         COALESCE(SUM(net_salary), 0) AS totalNet,
         COALESCE(SUM(payable_salary), 0) AS totalPayable,
         SUM(status = 'DRAFT') AS draft,
         SUM(status = 'FINALIZED') AS finalized,
         SUM(status = 'PAID') AS paid
       FROM payrolls
       WHERE payroll_period_id = ?`,
      [period.id],
    );

    return { period, ...stats[0] };
  },

  // ==================== OVERVIEW ====================

  async getOverview() {
    const [counts] = await pool.query(
      `SELECT
         (SELECT COUNT(id) FROM users WHERE isActive = 1 AND deletedAt IS NULL) AS totalUsers,
         (SELECT COUNT(u.id) FROM users u JOIN roles r ON r.id = u.roleId WHERE u.isActive = 1 AND u.deletedAt IS NULL AND r.code = 'USER') AS totalCustomers,
         (SELECT COUNT(u.id) FROM users u JOIN roles r ON r.id = u.roleId WHERE u.deletedAt IS NULL AND r.code = 'USER' AND u.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS newCustomers30Days,
         (SELECT COUNT(id) FROM products WHERE isActive = 1) AS totalProducts,
         (SELECT COUNT(id) FROM orders) AS totalOrders,
         (SELECT COALESCE(SUM(totalAmount), 0) FROM orders WHERE status IN (${REVENUE_STATUS_SQL})) AS totalRevenue,
         (SELECT COALESCE(SUM(totalAmount), 0) FROM orders WHERE status IN (${REVENUE_STATUS_SQL}) AND orderDate >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS current30dRevenue,
         (SELECT COALESCE(SUM(totalAmount), 0) FROM orders WHERE status IN (${REVENUE_STATUS_SQL}) AND orderDate >= DATE_SUB(NOW(), INTERVAL 60 DAY) AND orderDate < DATE_SUB(NOW(), INTERVAL 30 DAY)) AS previous30dRevenue,
         (SELECT COUNT(id) FROM orders WHERE status IN (${REVENUE_STATUS_SQL}) AND orderDate >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS current30dOrders,
         (SELECT COUNT(id) FROM orders WHERE status IN (${REVENUE_STATUS_SQL}) AND orderDate >= DATE_SUB(NOW(), INTERVAL 60 DAY) AND orderDate < DATE_SUB(NOW(), INTERVAL 30 DAY)) AS previous30dOrders,
         (SELECT COUNT(id) FROM employees WHERE status IN ('ACTIVE','PROBATION')) AS totalActiveEmployees,
         (SELECT COUNT(id) FROM leave_requests WHERE status = 'PENDING') AS pendingLeaveRequests,
         (SELECT COUNT(id) FROM resignation_requests WHERE status = 'PENDING') AS pendingResignations,
         (SELECT COUNT(i.id) FROM inventories i JOIN products p ON p.id = i.productId WHERE i.quantity <= 10 AND p.isActive = 1) AS lowStockProducts`,
    );

    const [recentNewCustomers] = await pool.query(
      `SELECT u.id, u.name, u.username, u.email, u.createdAt
       FROM users u
       JOIN roles r ON r.id = u.roleId
       WHERE u.deletedAt IS NULL
         AND r.code = 'USER'
         AND u.createdAt >= DATE_SUB(NOW(), INTERVAL 30 DAY)
       ORDER BY u.createdAt DESC
       LIMIT 5`,
    );

    return {
      ...counts[0],
      recentNewCustomers,
    };
  },
};

export default DashboardModel;
