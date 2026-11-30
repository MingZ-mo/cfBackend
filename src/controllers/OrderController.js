import OrderService from "../services/OrderService.js";

class OrderController {
  // Tạo đơn hàng mới
  static async createOrder(req, res, next) {
    try {
      const userId = req.user.id;
      const orderData = {
        cartItems: req.body.cartItems, // Mảng các sản phẩm từ giỏ hàng
        couponId: req.body.couponId || null,
        shipAddress: req.body.shipAddress || null, // Dùng nếu user nhập trực tiếp
        addressId: req.body.addressId || null, // ID của địa chỉ có sẵn
        newAddress: req.body.newAddress || null, // Dữ liệu địa chỉ mới để tạo
        paymentMethodCode: req.body.paymentMethodCode || "COD",
      };

      const order = await OrderService.createOrder(userId, orderData);
      res.status(201).json({
        success: true,
        message: "Đặt hàng thành công",
        data: order,
      });
    } catch (error) {
      next(error);
    }
  }

  // Lấy danh sách đơn hàng của user
  static async getOrders(req, res, next) {
    try {
      const userId = req.user.id;
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));

      const orders = await OrderService.getOrdersByUser(userId, page, limit);

      const totalCount = orders.length > 0 ? orders[0].total_count : 0;

      res.json({
        success: true,
        data: orders,
        pagination: {
          page,
          limit,
          total: totalCount,
          totalPages: Math.ceil(totalCount / limit),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  // Lấy chi tiết đơn hàng
  static async getOrderById(req, res, next) {
    try {
      const orderId = req.params.id;
      const isAdminOrSale =
        req.user.role?.code === "ADMIN" ||
        req.user.role?.code === "SALE" ||
        req.user.roleId === 1 ||
        req.user.roleId === 4;
      const userId = isAdminOrSale ? null : req.user.id;

      const order = await OrderService.getOrderById(orderId, userId);
      res.json({
        success: true,
        data: order,
      });
    } catch (error) {
      next(error);
    }
  }

  // Hủy đơn hàng
  static async cancelOrder(req, res, next) {
    try {
      const orderId = req.params.id;
      const userId = req.user.id;

      const order = await OrderService.cancelOrder(orderId, userId);
      res.json({
        success: true,
        message: "Hủy đơn hàng thành công",
        data: order,
      });
    } catch (error) {
      next(error);
    }
  }

  // User: Xác nhận đã nhận hàng (SHIPPING -> COMPLETED)
  static async confirmReceived(req, res, next) {
    try {
      const orderId = req.params.id;
      const userId = req.user.id;

      const order = await OrderService.confirmReceived(orderId, userId);
      res.json({
        success: true,
        message: "Xác nhận đã nhận hàng thành công",
        data: order,
      });
    } catch (error) {
      next(error);
    }
  }

  // Admin: Lấy tất cả đơn hàng
  static async getAllOrders(req, res, next) {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 10));
      const status = req.query.status || null;

      const orders = await OrderService.getAllOrders(page, limit, status);

      const totalCount = orders.length > 0 ? orders[0].total_count : 0;

      res.json({
        success: true,
        data: orders,
        pagination: {
          page,
          limit,
          total: totalCount,
          totalPages: Math.ceil(totalCount / limit),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  // Admin: Cập nhật trạng thái đơn hàng
  static async updateOrderStatus(req, res, next) {
    try {
      const orderId = req.params.id;
      const { status } = req.body;

      const order = await OrderService.updateOrderStatus(orderId, status);
      res.json({
        success: true,
        message: "Cập nhật trạng thái đơn hàng thành công",
        data: order,
      });
    } catch (error) {
      next(error);
    }
  }

  // User: Thanh toán lại đơn hàng đã hủy
  static async rePaymentOrder(req, res, next) {
    try {
      const userId = req.user.id;
      const orderId = parseInt(req.body.orderId);
      const paymentMethodCode = req.body.paymentMethodCode || "VNPAY";

      const order = await OrderService.rePaymentCancelledOrder(
        userId,
        orderId,
        paymentMethodCode,
      );

      res.status(201).json({
        success: true,
        message: "Tạo đơn hàng mới để thanh toán lại thành công",
        data: order,
      });
    } catch (error) {
      next(error);
    }
  }
}

export default OrderController;
