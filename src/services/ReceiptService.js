import * as ReceiptModel from "../models/ReceiptModel.js";
import * as PaymentModel from "../models/PaymentModel.js";

// ============================================
// Service xử lý logic nghiệp vụ biên nhận
// (Receipt được tự tạo khi confirm payment,
//  service này chủ yếu phục vụ truy vấn)
// ============================================

/**
 * Lấy receipt theo id (kiểm tra quyền truy cập)
 */
export async function getReceiptById(id, userId = null, roleCode = null) {
  const receipt = await ReceiptModel.getById(id);
  if (!receipt) {
    const error = new Error("Không tìm thấy biên nhận");
    error.statusCode = 404;
    throw error;
  }

  if (
    roleCode !== "ADMIN" &&
    roleCode !== "SALE" &&
    receipt.order_user_id !== userId
  ) {
    const error = new Error("Bạn không có quyền xem biên nhận này");
    error.statusCode = 403;
    throw error;
  }

  return formatReceiptResponse(receipt);
}

/**
 * Lấy receipt theo order_id (kiểm tra quyền)
 */
export async function getReceiptsByOrderId(orderId, userId, roleCode) {
  const order = await PaymentModel.getOrderById(orderId);
  if (!order) {
    const error = new Error("Không tìm thấy đơn hàng");
    error.statusCode = 404;
    throw error;
  }

  if (
    roleCode !== "ADMIN" &&
    roleCode !== "SALE" &&
    order.userId !== userId
  ) {
    const error = new Error("Bạn không có quyền xem biên nhận đơn hàng này");
    error.statusCode = 403;
    throw error;
  }

  const receipts = await ReceiptModel.getByOrderId(orderId);
  return receipts.map(formatReceiptResponse);
}

/**
 * Admin lấy danh sách receipts (phân trang + filter)
 */
export async function getAllReceipts({
  orderId,
  paymentMethod,
  page = 1,
  limit = 10,
}) {
  return await ReceiptModel.getAll({ orderId, paymentMethod, page, limit });
}

// ============================================
// Helper format response
// ============================================

function formatReceiptResponse(row) {
  if (!row) return null;
  return {
    id: row.id,
    paymentId: row.payment_id,
    amount: row.amount,
    orderId: row.order_id,
    paymentMethod: row.payment_method,
    description: row.description,
    paymentStatus: row.payment_status || undefined,
    orderStatus: row.order_status || undefined,
    orderDate: row.orderDate || undefined,
    orderUserId: row.order_user_id || undefined,
  };
}
