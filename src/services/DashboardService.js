// Service Dashboard — xử lý logic nghiệp vụ thống kê
import DashboardModel from "../models/DashboardModel.js";

function calculateGrowthPercent(current, previous) {
  const cur = Number(current || 0);
  const prev = Number(previous || 0);
  if (prev <= 0) {
    return cur > 0 ? 100 : 0;
  }
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

const DashboardService = {
  /**
   * Thống kê doanh thu bán hàng (tính trên đơn đã thu tiền / đang giao / hoàn thành)
   */
  async getSalesStats({ from, to, prevFrom, prevTo }) {
    const [
      summary,
      prevSummary,
      periodBreakdown,
      cogsSummary,
      revenueByDay,
      paymentMethods,
      categoryDistribution,
      customerSummary,
    ] = await Promise.all([
      DashboardModel.getSalesStats(from, to),
      DashboardModel.getSalesStats(prevFrom, prevTo),
      DashboardModel.getOrderBreakdownInRange(from, to),
      DashboardModel.getCogsSummaryInRange(from, to),
      DashboardModel.getRevenueByDay(from, to),
      DashboardModel.getPaymentMethodBreakdown(from, to),
      DashboardModel.getCategoryDistribution(),
      DashboardModel.getCustomerSummary(),
    ]);

    const paidOrders = Number(summary.totalOrders || 0);
    const paidRevenue = Number(summary.totalRevenue || 0);
    const previousRevenue = Number(prevSummary.totalRevenue || 0);
    const previousOrders = Number(prevSummary.totalOrders || 0);
    const totalCustomers = Number(customerSummary.totalCustomers || 0);
    const allOrders = Number(periodBreakdown.allOrders || 0);
    const totalCOGS = Number(cogsSummary.totalCOGS || 0);

    return {
      totalOrders: paidOrders,
      paidOrders,
      totalRevenue: paidRevenue,
      paidRevenue,
      averageOrderValue: paidOrders > 0 ? Math.round(paidRevenue / paidOrders) : 0,
      allOrders,
      grossOrderValue: Number(periodBreakdown.grossOrderValue || 0),
      pendingOrders: Number(periodBreakdown.pendingOrders || 0),
      paidStatusOrders: Number(periodBreakdown.paidStatusOrders || 0),
      shippingOrders: Number(periodBreakdown.shippingOrders || 0),
      completedOrders: Number(periodBreakdown.completedOrders || 0),
      cancelledOrders: Number(periodBreakdown.cancelledOrders || 0),
      pendingRevenue: Number(periodBreakdown.pendingRevenue || 0),
      cancelledRevenue: Number(periodBreakdown.cancelledRevenue || 0),
      totalCustomers,
      conversionRate:
        totalCustomers > 0
          ? Math.round((paidOrders / totalCustomers) * 1000) / 10
          : 0,
      previousRevenue,
      previousOrders,
      revenueGrowth: calculateGrowthPercent(paidRevenue, previousRevenue),
      ordersGrowth: calculateGrowthPercent(paidOrders, previousOrders),
      totalCOGS,
      estimatedProfit: Math.round(paidRevenue - totalCOGS),
      hasCostData: Boolean(cogsSummary.hasCostData),
      revenueByDay,
      paymentMethodBreakdown: paymentMethods,
      categoryDistribution,
    };
  },

  /**
   * Báo cáo xuất hàng & lợi nhuận theo tháng / quý / năm
   */
  async getSalesReport({ type, month, quarter, year }) {
    return DashboardModel.getSalesReport({ type, month, quarter, year });
  },

  /**
   * Thống kê đơn hàng theo trạng thái
   */
  async getOrderStats(recentLimit) {
    const [stats, overduePendingOrders, recentOrders] = await Promise.all([
      DashboardModel.getOrderStats(),
      DashboardModel.getOverduePendingOrders(24, 5),
      DashboardModel.getRecentOrders(recentLimit),
    ]);

    return {
      total: Number(stats.total || 0),
      byStatus: {
        PENDING: Number(stats.pending || 0),
        PAID: Number(stats.paid || 0),
        SHIPPING: Number(stats.shipping || 0),
        COMPLETED: Number(stats.completed || 0),
        CANCELLED: Number(stats.cancelled || 0),
      },
      overduePendingCount: Number(stats.overduePendingCount || 0),
      overduePendingOrders,
      recentOrders,
    };
  },

  /**
   * Top sản phẩm bán chạy
   */
  async getTopProducts(from, to, limit) {
    return DashboardModel.getTopSellingProducts(from, to, limit);
  },

  /**
   * Sản phẩm tồn kho thấp
   */
  async getLowStockProducts(threshold) {
    return DashboardModel.getLowStockProducts(threshold);
  },

  /**
   * Thống kê nhân sự
   */
  async getHrStats() {
    return DashboardModel.getHrStats();
  },

  /**
   * Thống kê lương theo kỳ
   */
  async getPayrollStats(periodId) {
    const result = await DashboardModel.getPayrollStats(periodId);
    if (!result) {
      const error = new Error("Không tìm thấy kỳ lương");
      error.statusCode = 404;
      throw error;
    }
    return result;
  },

  /**
   * Tổng quan hệ thống
   */
  async getOverview() {
    const overview = await DashboardModel.getOverview();
    return {
      totalUsers: Number(overview.totalUsers || 0),
      totalCustomers: Number(overview.totalCustomers || 0),
      newCustomers30Days: Number(overview.newCustomers30Days || 0),
      totalProducts: Number(overview.totalProducts || 0),
      totalOrders: Number(overview.totalOrders || 0),
      totalRevenue: Number(overview.totalRevenue || 0),
      totalActiveEmployees: Number(overview.totalActiveEmployees || 0),
      pendingLeaveRequests: Number(overview.pendingLeaveRequests || 0),
      pendingResignations: Number(overview.pendingResignations || 0),
      lowStockProducts: Number(overview.lowStockProducts || 0),
      recentNewCustomers: overview.recentNewCustomers || [],
      revenueGrowth: calculateGrowthPercent(
        overview.current30dRevenue,
        overview.previous30dRevenue,
      ),
      ordersGrowth: calculateGrowthPercent(
        overview.current30dOrders,
        overview.previous30dOrders,
      ),
    };
  },
};

export default DashboardService;
