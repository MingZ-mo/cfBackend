// Controller Dashboard — xử lý request/response cho các API thống kê
import DashboardService from "../services/DashboardService.js";

function formatLocalDateTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function parseDateParam(raw, fallbackDate, endOfDay = false) {
  if (!raw) return fallbackDate;
  const parsed = new Date(`${String(raw).trim()}T${endOfDay ? "23:59:59" : "00:00:00"}`);
  return Number.isNaN(parsed.getTime()) ? fallbackDate : parsed;
}

/**
 * Helper: lấy khoảng ngày (mặc định 30 ngày gần nhất) kèm kỳ trước có độ dài tương đương
 */
function getDateRange(query) {
  const now = new Date();
  let toDate = parseDateParam(query.to, now, true);
  let fromDate = parseDateParam(
    query.from,
    new Date(toDate.getTime() - 29 * 24 * 60 * 60 * 1000),
    false,
  );
  if (query.from) {
    fromDate.setHours(0, 0, 0, 0);
  } else {
    fromDate.setHours(0, 0, 0, 0);
  }

  if (fromDate > toDate) {
    const swapped = fromDate;
    fromDate = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 0, 0, 0);
    toDate = new Date(swapped.getFullYear(), swapped.getMonth(), swapped.getDate(), 23, 59, 59);
  }

  const durationMs = Math.max(24 * 60 * 60 * 1000 - 1000, toDate.getTime() - fromDate.getTime());
  const prevToDate = new Date(fromDate.getTime() - 1000);
  const prevFromDate = new Date(prevToDate.getTime() - durationMs);

  return {
    from: formatLocalDateTime(fromDate),
    to: formatLocalDateTime(toDate),
    prevFrom: formatLocalDateTime(prevFromDate),
    prevTo: formatLocalDateTime(prevToDate),
  };
}

const DashboardController = {
  // GET /dashboard/sales?from=&to=
  async getSalesStats(req, res, next) {
    try {
      const range = getDateRange(req.query);
      const data = await DashboardService.getSalesStats(range);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  // GET /dashboard/sales/report?type=month|quarter|year&month=&quarter=&year=
  async getSalesReport(req, res, next) {
    try {
      const type = ["month", "quarter", "year"].includes(req.query.type)
        ? req.query.type
        : "month";
      const now = new Date();
      const month = String(req.query.month || now.toISOString().slice(0, 7));
      const quarter = Math.min(4, Math.max(1, parseInt(req.query.quarter, 10) || 1));
      const year = Math.min(2100, Math.max(2000, parseInt(req.query.year, 10) || now.getFullYear()));

      const data = await DashboardService.getSalesReport({
        type,
        month,
        quarter,
        year,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  // GET /dashboard/orders?recentLimit=10
  async getOrderStats(req, res, next) {
    try {
      const recentLimit = Math.min(
        100,
        Math.max(1, parseInt(req.query.recentLimit, 10) || 10),
      );
      const data = await DashboardService.getOrderStats(recentLimit);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  // GET /dashboard/products/top?from=&to=&limit=10
  async getTopProducts(req, res, next) {
    try {
      const { from, to } = getDateRange(req.query);
      const limit = Math.min(
        100,
        Math.max(1, parseInt(req.query.limit, 10) || 10),
      );
      const data = await DashboardService.getTopProducts(from, to, limit);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  // GET /dashboard/products/low-stock?threshold=10
  async getLowStockProducts(req, res, next) {
    try {
      const threshold = Math.min(
        1000,
        Math.max(0, parseInt(req.query.threshold, 10) || 10),
      );
      const data = await DashboardService.getLowStockProducts(threshold);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  // GET /dashboard/hr
  async getHrStats(req, res, next) {
    try {
      const data = await DashboardService.getHrStats();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  // GET /dashboard/payroll?periodId=
  async getPayrollStats(req, res, next) {
    try {
      const periodId = req.query.periodId
        ? parseInt(req.query.periodId, 10)
        : null;
      const data = await DashboardService.getPayrollStats(periodId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },

  // GET /dashboard/overview
  async getOverview(req, res, next) {
    try {
      const data = await DashboardService.getOverview();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
};

export default DashboardController;
