import { VNPay } from "vnpay/vnpay";
import * as PaymentModel from "../models/PaymentModel.js";
import * as ReceiptModel from "../models/ReceiptModel.js";
import OrderModel from "../models/OrderModel.js";
import { pool } from "../config/db.js";
import { vnpayConfig, validateVnpayConfig } from "../config/vnpay.js";
import {
  formatVnpayDate,
  getVnpayResponseMessage,
  generateVnpayTxnRef,
} from "../utils/vnpayHelpers.js";

// Khởi tạo VNPay instance
validateVnpayConfig();
const vnpay = new VNPay({
  tmnCode: vnpayConfig.vnp_TmnCode,
  secureSecret: vnpayConfig.vnp_HashSecret,
  vnpayHost: vnpayConfig.vnp_Url,
  testMode: process.env.VNPAY_TEST_MODE !== "false",
  hashAlgorithm: "SHA512",
});

/**
 * Service xử lý logic nghiệp vụ thanh toán VNPay
 */
class VnpayService {
  /**
   * Tạo URL thanh toán VNPay
   * (Được gọi từ PaymentService.createPayment khi method = VNPAY)
   */
  static async createPaymentUrl(userId, paymentData) {
    // Order đã được validate bởi PaymentService, chỉ cần lấy lại
    const order = await PaymentModel.getOrderById(paymentData.orderId);

    // Lấy payment method VNPAY
    const paymentMethod = await PaymentModel.getPaymentMethodByCode("VNPAY");
    if (!paymentMethod) {
      const error = new Error(
        "Phương thức thanh toán VNPay chưa được cấu hình",
      );
      error.statusCode = 400;
      throw error;
    }

    // Tạo payment + ewallet detail trong transaction
    const conn = await pool.getConnection();
    let paymentId;
    try {
      await conn.beginTransaction();

      paymentId = await PaymentModel.create(conn, {
        orderId: paymentData.orderId,
        paymentMethodId: paymentMethod.payment_method_id,
        amount: order.totalAmount,
        currency: "VND",
        status: "PENDING",
      });

      const txnRef = generateVnpayTxnRef(paymentData.orderId);

      await PaymentModel.createEwalletDetails(conn, paymentId, {
        provider: "VNPAY",
        transactionId: txnRef,
      });

      await conn.commit();

      // Tạo URL thanh toán VNPay
      const amount = Math.round(order.totalAmount);
      const paymentUrl = vnpay.buildPaymentUrl({
        vnp_Amount: amount,
        vnp_TxnRef: txnRef,
        vnp_OrderInfo:
          paymentData.orderInfo || `Thanh toan don hang ${paymentData.orderId}`,
        vnp_OrderType: "other",
        vnp_ReturnUrl: vnpayConfig.vnp_ReturnUrl,
        vnp_IpAddr: paymentData.ipAddr || "127.0.0.1",
        vnp_Locale: paymentData.locale || "vn",
        vnp_CreateDate: formatVnpayDate(new Date()),
      });

      return {
        paymentId,
        paymentUrl,
        orderId: paymentData.orderId,
        amount,
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  static parseOrderIdFromTxnRef(txnRef) {
    const rawOrderId = String(txnRef ?? "").split("_")[0].trim();
    if (!/^\d+$/.test(rawOrderId)) {
      return null;
    }
    const orderId = Number.parseInt(rawOrderId, 10);
    return Number.isSafeInteger(orderId) && orderId > 0 ? orderId : null;
  }

  static async cancelPendingVnpayOrder({
    orderId,
    paymentId,
    responseCode,
    transactionNo = null,
  }) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [paymentRows] = await conn.query(
        `SELECT p.payment_id, p.status, pm.code AS payment_method_code
         FROM payments p
         JOIN payment_methods pm ON p.payment_method_id = pm.payment_method_id
         WHERE p.payment_id = ?
         FOR UPDATE`,
        [paymentId],
      );

      const [orderRows] = await conn.query(
        `SELECT id, userId, status
         FROM orders
         WHERE id = ?
         FOR UPDATE`,
        [orderId],
      );

      const lockedPayment = paymentRows[0];
      const lockedOrder = orderRows[0];

      if (
        !lockedPayment ||
        !lockedOrder ||
        lockedPayment.payment_method_code !== "VNPAY" ||
        lockedPayment.status !== "PENDING" ||
        lockedOrder.status !== "PENDING"
      ) {
        await conn.rollback();
        return {
          cancelled: false,
          paymentStatus: lockedPayment?.status || null,
          orderStatus: lockedOrder?.status || null,
        };
      }

      await PaymentModel.updateStatusConn(conn, paymentId, "FAILED");
      await OrderModel.cancelOrderInTransaction(
        conn,
        orderId,
        lockedOrder.userId,
        { restock: false },
      );

      await conn.query(
        `UPDATE payment_ewallet_details
         SET transaction_id = COALESCE(NULLIF(NULLIF(?, ''), '0'), transaction_id),
             response_code = ?,
             paid_at = NOW()
         WHERE payment_id = ?`,
        [String(transactionNo || "").trim(), responseCode || null, paymentId],
      );

      await conn.commit();
      return {
        cancelled: true,
        paymentStatus: "FAILED",
        orderStatus: "CANCELLED",
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  /**
   * Xác thực và xử lý callback từ VNPay (return URL)
   */
  static async verifyReturn(vnpayReturnData) {
    const verifyResult = vnpay.verifyReturnUrl(vnpayReturnData);
    if (!verifyResult?.isVerified) {
      const error = new Error("Chữ ký không hợp lệ");
      error.statusCode = 400;
      throw error;
    }

    const responseCode = vnpayReturnData.vnp_ResponseCode;
    const txnRef = vnpayReturnData.vnp_TxnRef;
    const amount = Number(vnpayReturnData.vnp_Amount) / 100;
    const transactionNo = vnpayReturnData.vnp_TransactionNo;

    const orderId = VnpayService.parseOrderIdFromTxnRef(txnRef);
    if (!orderId) {
      const error = new Error("Mã giao dịch không hợp lệ");
      error.statusCode = 400;
      throw error;
    }

    const payment = await PaymentModel.getByOrderId(orderId);
    if (!payment) {
      const error = new Error("Không tìm thấy thông tin thanh toán");
      error.statusCode = 404;
      throw error;
    }

    const order = await PaymentModel.getOrderById(orderId);
    if (!order) {
      const error = new Error("Không tìm thấy đơn hàng");
      error.statusCode = 404;
      throw error;
    }

    let paymentStatus = payment.status;
    let orderStatus = order.status;

    // Khi giao dịch VNPay thất bại / khách hàng hủy thanh toán (responseCode !== "00"),
    // chuyển ngay đơn chưa chốt từ PENDING -> CANCELLED (giữ nguyên giỏ hàng).
    if (
      responseCode !== "00" &&
      amount === Math.round(Number(order.totalAmount)) &&
      payment.payment_method_code === "VNPAY"
    ) {
      const cancelResult = await VnpayService.cancelPendingVnpayOrder({
        orderId,
        paymentId: payment.payment_id,
        responseCode,
        transactionNo,
      });
      if (cancelResult.paymentStatus) {
        paymentStatus = cancelResult.paymentStatus;
      }
      if (cancelResult.orderStatus) {
        orderStatus = cancelResult.orderStatus;
      }
    }

    const message =
      responseCode === "00"
        ? "Giao dịch đã được ghi nhận, chờ IPN xác nhận"
        : getVnpayResponseMessage(responseCode);

    return {
      success: responseCode === "00",
      message,
      orderId,
      paymentId: payment.payment_id,
      amount,
      transactionNo,
      responseCode,
      paymentStatus,
      orderStatus,
    };
  }

  /**
   * Xử lý IPN (Instant Payment Notification) từ VNPay
   */
  static async handleIPN(vnpayIpnData) {
    try {
      console.info("[VNPay][IPN] Incoming", {
        vnp_TxnRef: vnpayIpnData.vnp_TxnRef,
        vnp_ResponseCode: vnpayIpnData.vnp_ResponseCode,
        vnp_Amount: vnpayIpnData.vnp_Amount,
        vnp_TransactionNo: vnpayIpnData.vnp_TransactionNo,
      });

      const isValid = vnpay.verifyReturnUrl(vnpayIpnData);
      if (!isValid) {
        console.warn("[VNPay][IPN] Invalid signature");
        return { RspCode: "97", Message: "Invalid Signature" };
      }

      const responseCode = vnpayIpnData.vnp_ResponseCode;
      const txnRef = vnpayIpnData.vnp_TxnRef;
      const amount = Number(vnpayIpnData.vnp_Amount) / 100;
      const orderId = VnpayService.parseOrderIdFromTxnRef(txnRef);
      if (!orderId) {
        console.warn("[VNPay][IPN] Invalid txnRef", { txnRef });
        return { RspCode: "01", Message: "Order not found" };
      }

      const order = await PaymentModel.getOrderById(orderId);
      if (!order) {
        console.warn("[VNPay][IPN] Order not found", { orderId });
        return { RspCode: "01", Message: "Order not found" };
      }

      const orderAmount = Number(order.totalAmount);
      if (amount !== orderAmount) {
        console.warn("[VNPay][IPN] Invalid amount", {
          orderId,
          amount,
          expected: orderAmount,
        });
        return { RspCode: "04", Message: "Invalid amount" };
      }

      const payment = await PaymentModel.getByOrderId(orderId);
      if (!payment) {
        console.warn("[VNPay][IPN] Payment not found", { orderId });
        return { RspCode: "01", Message: "Payment not found" };
      }

      if (payment.status === "SUCCESS") {
        console.info("[VNPay][IPN] Payment already success", {
          orderId,
          paymentId: payment.payment_id,
        });
        return { RspCode: "02", Message: "Order already confirmed" };
      }

      if (responseCode === "00") {
        if (payment.status !== "PENDING") {
          console.info("[VNPay][IPN] Payment not pending", {
            orderId,
            paymentId: payment.payment_id,
            status: payment.status,
          });
          return { RspCode: "02", Message: "Order already confirmed" };
        }

        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();

          await PaymentModel.updateStatusConn(
            conn,
            payment.payment_id,
            "SUCCESS",
          );

          console.info("[VNPay][IPN] Finalizing order", {
            orderId,
            paymentId: payment.payment_id,
          });

          // Finalize nghiệp vụ bán hàng tại IPN success -> chuyển trạng thái đơn sang PAID
          await OrderModel.finalizeOrderAfterPayment(conn, orderId, {
            targetStatus: "PAID",
          });

          const [existingReceipt] = await conn.query(
            `SELECT id FROM receipts WHERE order_id = ? OR payment_id = ? LIMIT 1 FOR UPDATE`,
            [orderId, payment.payment_id],
          );

          if (existingReceipt.length === 0) {
            await ReceiptModel.create(conn, {
              paymentId: payment.payment_id,
              amount: payment.amount,
              orderId: orderId,
              paymentMethod: "vnpay",
              description: `Biên nhận VNPay IPN đơn hàng #${orderId}`,
            });
          }

          await conn.query(
            `UPDATE payment_ewallet_details
             SET transaction_id = ?, response_code = ?, paid_at = NOW()
             WHERE payment_id = ?`,
            [
              vnpayIpnData.vnp_TransactionNo || null,
              responseCode,
              payment.payment_id,
            ],
          );

          console.info("[VNPay][IPN] Order finalized", {
            orderId,
            paymentId: payment.payment_id,
          });

          await conn.commit();
        } catch (err) {
          await conn.rollback();
          throw err;
        } finally {
          conn.release();
        }
        return { RspCode: "00", Message: "Success" };
      } else {
        if (payment.status === "PENDING") {
          console.info("[VNPay][IPN] Payment failed, cancelling order", {
            orderId,
            paymentId: payment.payment_id,
            responseCode,
          });
          await VnpayService.cancelPendingVnpayOrder({
            orderId,
            paymentId: payment.payment_id,
            responseCode,
            transactionNo: vnpayIpnData.vnp_TransactionNo || null,
          });
        }

        return { RspCode: "00", Message: "Success" };
      }
    } catch (error) {
      console.error("VNPay IPN Error:", error);
      return { RspCode: "99", Message: "Unknown error" };
    }
  }

  /**
   * Query thông tin giao dịch từ VNPay
   */
  static async queryTransaction(orderId, transactionDate) {
    const payment = await PaymentModel.getByOrderId(orderId);
    if (!payment) {
      const error = new Error("Không tìm thấy thông tin thanh toán");
      error.statusCode = 404;
      throw error;
    }

    const [rows] = await pool.query(
      "SELECT transaction_id FROM payment_ewallet_details WHERE payment_id = ?",
      [payment.payment_id],
    );
    const transactionId = rows[0]?.transaction_id;

    if (!transactionId) {
      const error = new Error("Không tìm thấy mã giao dịch");
      error.statusCode = 404;
      throw error;
    }

    const queryResult = vnpay.queryDr({
      vnp_TxnRef: transactionId,
      vnp_TransactionDate: transactionDate || formatVnpayDate(new Date()),
      vnp_CreateDate: formatVnpayDate(new Date()),
      vnp_IpAddr: "127.0.0.1",
    });

    return queryResult;
  }
}

export default VnpayService;
