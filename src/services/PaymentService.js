import { pool } from "../config/db.js";
import * as PaymentModel from "../models/PaymentModel.js";
import OrderModel from "../models/OrderModel.js";
import VnpayService from "./VnpayService.js";

// ============================================
// Service xử lý logic nghiệp vụ thanh toán
// ============================================

// Map payment_method code -> loại detail
const METHOD_DETAIL_MAP = {
  CASH: null, // không cần detail
  CARD: "card",
  MOMO: "ewallet",
  VNPAY: "ewallet",
  PAYPAL: "ewallet",
};

/**
 * Tạo payment cho đơn hàng
 * Flow: validate order → check existing payment → create payment + detail → (VNPay: trả URL)
 */
export async function createPayment(userId, data) {
  // Kiểm tra order
  const order = await PaymentModel.getOrderById(data.orderId);
  if (!order) {
    const error = new Error("Đơn hàng không tồn tại");
    error.statusCode = 404;
    throw error;
  }
  if (order.userId !== userId) {
    const error = new Error("Bạn không có quyền thanh toán đơn hàng này");
    error.statusCode = 403;
    throw error;
  }
  if (order.status !== "PENDING") {
    const error = new Error(
      `Đơn hàng đang ở trạng thái ${order.status}, không thể thanh toán`,
    );
    error.statusCode = 400;
    throw error;
  }

  // Kiểm tra đã có payment SUCCESS
  const existingPayment = await PaymentModel.getByOrderId(data.orderId);
  if (existingPayment && existingPayment.status === "SUCCESS") {
    const error = new Error("Đơn hàng đã được thanh toán");
    error.statusCode = 400;
    throw error;
  }

  // Lấy payment method
  const method = await PaymentModel.getPaymentMethodByCode(
    data.paymentMethodCode,
  );
  if (!method) {
    const error = new Error(
      `Phương thức thanh toán ${data.paymentMethodCode} không khả dụng`,
    );
    error.statusCode = 400;
    throw error;
  }

  // Nếu VNPay → delegate sang VnpayService
  if (data.paymentMethodCode === "VNPAY") {
    return await VnpayService.createPaymentUrl(userId, {
      orderId: data.orderId,
      orderInfo: data.orderInfo,
      ipAddr: data.ipAddr,
      locale: data.locale,
    });
  }

  // Các method khác: tạo payment + detail trong transaction
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const paymentId = await PaymentModel.create(conn, {
      orderId: data.orderId,
      paymentMethodId: method.payment_method_id,
      amount: order.totalAmount,
      currency: "VND",
      status: "PENDING",
    });

    // Tạo detail tương ứng
    const detailType = METHOD_DETAIL_MAP[data.paymentMethodCode];
    if (detailType === "ewallet") {
      await PaymentModel.createEwalletDetails(conn, paymentId, {
        provider: data.paymentMethodCode, // MOMO, PAYPAL...
        transactionId: data.transactionId || null,
      });
    } else if (detailType === "card") {
      await PaymentModel.createCardDetails(conn, paymentId, {
        cardType: data.cardType,
        last4Digits: data.last4Digits,
        cardHolderName: data.cardHolderName,
        bankName: data.bankName,
      });
    }
    // CASH: không cần detail

    await conn.commit();

    const payment = await PaymentModel.getById(paymentId);
    return formatPaymentResponse(payment);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Admin/Sale xác nhận thanh toán thành công (COD, chuyển khoản, hoặc xác nhận thủ công)
 * Flow: khóa payment & order -> finalize kho/cart nếu là online chưa chốt -> payment SUCCESS -> order COMPLETED -> tạo receipt (idempotent)
 */
export async function confirmPayment(paymentId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [paymentRows] = await conn.query(
      `SELECT p.*, pm.code AS payment_method_code, pm.name AS payment_method_name
       FROM payments p
       JOIN payment_methods pm ON p.payment_method_id = pm.payment_method_id
       WHERE p.payment_id = ?
       FOR UPDATE`,
      [paymentId],
    );

    if (paymentRows.length === 0) {
      const error = new Error("Không tìm thấy thanh toán");
      error.statusCode = 404;
      throw error;
    }

    const payment = paymentRows[0];
    if (payment.status !== "PENDING") {
      const error = new Error(
        `Thanh toán đang ở trạng thái ${payment.status}, không thể xác nhận`,
      );
      error.statusCode = 400;
      throw error;
    }

    const [orderRows] = await conn.query(
      `SELECT id, userId, status, totalAmount FROM orders WHERE id = ? FOR UPDATE`,
      [payment.order_id],
    );

    if (orderRows.length === 0) {
      const error = new Error("Không tìm thấy đơn hàng");
      error.statusCode = 404;
      throw error;
    }

    const order = orderRows[0];
    if (order.status === "CANCELLED" || order.status === "COMPLETED") {
      const error = new Error(
        order.status === "CANCELLED"
          ? "Đơn hàng đã bị hủy, không thể xác nhận thanh toán"
          : "Đơn hàng đã hoàn thành trước đó",
      );
      error.statusCode = 400;
      throw error;
    }

    const [successPayments] = await conn.query(
      `SELECT payment_id FROM payments WHERE order_id = ? AND status = 'SUCCESS' LIMIT 1`,
      [order.id],
    );
    if (successPayments.length > 0) {
      const error = new Error("Đơn hàng đã có giao dịch thanh toán thành công");
      error.statusCode = 400;
      throw error;
    }

    const unfinalizedOnline = await OrderModel.isUnfinalizedOnlinePendingOrder(
      conn,
      order.id,
      order.status,
    );

    if (unfinalizedOnline) {
      await OrderModel.deductInventoryAndClearCartForOrder(
        conn,
        order.id,
        order.userId,
      );
    }

    await OrderModel.syncPaymentAndReceiptOnPaidOrCompleted(conn, {
      orderId: order.id,
      totalAmount: order.totalAmount,
      preferredPayment: payment,
    });

    const nextOrderStatus =
      order.status === "PENDING"
        ? "PAID"
        : order.status === "SHIPPING"
          ? "COMPLETED"
          : order.status;
    if (nextOrderStatus !== order.status) {
      await PaymentModel.updateOrderStatusConn(conn, order.id, nextOrderStatus);
    }

    await conn.commit();

    const updated = await PaymentModel.getById(paymentId);
    return formatPaymentResponse(updated);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Admin đánh dấu thanh toán thất bại -> đồng bộ hủy đơn & hoàn kho (nếu đơn đã trừ kho)
 */
export async function failPayment(paymentId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [paymentRows] = await conn.query(
      `SELECT p.*, pm.code AS payment_method_code
       FROM payments p
       JOIN payment_methods pm ON p.payment_method_id = pm.payment_method_id
       WHERE p.payment_id = ?
       FOR UPDATE`,
      [paymentId],
    );

    if (paymentRows.length === 0) {
      const error = new Error("Không tìm thấy thanh toán");
      error.statusCode = 404;
      throw error;
    }

    const payment = paymentRows[0];
    if (payment.status !== "PENDING") {
      const error = new Error(
        `Thanh toán đang ở trạng thái ${payment.status}, không thể đánh dấu thất bại`,
      );
      error.statusCode = 400;
      throw error;
    }

    const [orderRows] = await conn.query(
      `SELECT id, status, couponId FROM orders WHERE id = ? FOR UPDATE`,
      [payment.order_id],
    );
    const order = orderRows[0] || null;

    if (order && order.status === "COMPLETED") {
      const error = new Error(
        "Đơn hàng đã hoàn thành, không thể đánh dấu thanh toán thất bại",
      );
      error.statusCode = 400;
      throw error;
    }

    const unfinalizedOnline =
      order &&
      (await OrderModel.isUnfinalizedOnlinePendingOrder(
        conn,
        order.id,
        order.status,
      ));

    await PaymentModel.updateStatusConn(conn, paymentId, "FAILED");

    if (["VNPAY", "MOMO", "PAYPAL"].includes(payment.payment_method_code)) {
      await conn.query(
        `UPDATE payment_ewallet_details
         SET response_code = COALESCE(response_code, 'ADMIN_FAILED')
         WHERE payment_id = ?`,
        [paymentId],
      );
    }

    if (order && order.status !== "CANCELLED") {
      if (!unfinalizedOnline) {
        await OrderModel.restockOrderItems(conn, order.id);
      }
      await PaymentModel.updateOrderStatusConn(conn, order.id, "CANCELLED");
      await OrderModel.releaseCouponUsage(conn, order.couponId);
      await conn.query(
        `UPDATE payments SET status = 'FAILED' WHERE order_id = ? AND status = 'PENDING'`,
        [order.id],
      );
    }

    await conn.commit();

    const updated = await PaymentModel.getById(paymentId);
    return formatPaymentResponse(updated);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Lấy thông tin payment theo id (kiểm tra quyền truy cập)
 */
export async function getPaymentById(paymentId, userId = null, roleCode = null) {
  const payment = await PaymentModel.getById(paymentId);
  if (!payment) {
    const error = new Error("Không tìm thấy thanh toán");
    error.statusCode = 404;
    throw error;
  }

  if (
    roleCode !== "ADMIN" &&
    roleCode !== "SALE" &&
    payment.order_user_id !== userId
  ) {
    const error = new Error("Bạn không có quyền xem thanh toán này");
    error.statusCode = 403;
    throw error;
  }

  return formatPaymentResponse(payment);
}

/**
 * Lấy payment của đơn hàng (kiểm tra quyền truy cập)
 */
export async function getOrderPayment(orderId, userId, roleCode) {
  const order = await PaymentModel.getOrderById(orderId);
  if (!order) {
    const error = new Error("Đơn hàng không tồn tại");
    error.statusCode = 404;
    throw error;
  }

  // Chỉ admin/sale hoặc chủ đơn hàng mới xem được
  if (roleCode !== "ADMIN" && roleCode !== "SALE" && order.userId !== userId) {
    const error = new Error("Bạn không có quyền xem thanh toán đơn hàng này");
    error.statusCode = 403;
    throw error;
  }

  const payment = await PaymentModel.getByOrderId(orderId);
  if (!payment) {
    const error = new Error("Đơn hàng chưa có thanh toán");
    error.statusCode = 404;
    throw error;
  }
  return formatPaymentResponse(payment);
}

/**
 * Lịch sử thanh toán của user
 */
export async function getPaymentHistory(userId, page = 1, limit = 10) {
  return await PaymentModel.getByUserId({ userId, page, limit });
}

/**
 * Admin lấy danh sách payment (phân trang + filter)
 */
export async function getAllPayments({
  status,
  paymentMethodCode,
  page = 1,
  limit = 10,
}) {
  return await PaymentModel.getAll({ status, paymentMethodCode, page, limit });
}

/**
 * Lấy danh sách payment methods
 */
export async function getPaymentMethods() {
  return await PaymentModel.getAllPaymentMethods();
}

// === VNPay delegation (giữ nguyên flow cũ) ===

export async function verifyVnpayReturn(vnpayReturnData) {
  return await VnpayService.verifyReturn(vnpayReturnData);
}

export async function handleVnpayIPN(vnpayIpnData) {
  return await VnpayService.handleIPN(vnpayIpnData);
}

export async function queryVnpayTransaction(orderId, transactionDate) {
  return await VnpayService.queryTransaction(orderId, transactionDate);
}

// ============================================
// Helper format response
// ============================================

function formatPaymentResponse(row) {
  if (!row) return null;

  const result = {
    paymentId: row.payment_id,
    orderId: row.order_id,
    amount: row.amount,
    currency: row.currency,
    status: row.status,
    createdAt: row.created_at,
    paymentMethod: {
      code: row.payment_method_code,
      name: row.payment_method_name,
    },
  };

  // Thêm chi tiết theo loại
  if (row.ewallet_provider) {
    result.ewalletDetails = {
      provider: row.ewallet_provider,
      transactionId: row.ewallet_transaction_id,
      responseCode: row.ewallet_response_code,
      paidAt: row.ewallet_paid_at,
    };
  }
  if (row.bank_transfer_bank || row.bank_transfer_account) {
    result.bankTransferDetails = {
      bankName: row.bank_transfer_bank,
      accountNumber: row.bank_transfer_account,
      transferReference: row.bank_transfer_reference,
    };
  }
  if (row.card_type || row.last_4_digits) {
    result.cardDetails = {
      cardType: row.card_type,
      last4Digits: row.last_4_digits,
      cardHolderName: row.card_holder_name,
      bankName: row.card_bank_name,
    };
  }

  return result;
}
