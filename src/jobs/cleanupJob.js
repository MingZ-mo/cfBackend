import { pool } from "../config/db.js";
import OrderModel from "../models/OrderModel.js";

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
const DEFAULT_VNPAY_TIMEOUT_MINUTES = 30;

let cleanupTimer = null;
let isCleanupRunning = false;

/**
 * Tự động hủy các đơn hàng VNPay treo ở trạng thái PENDING quá thời gian quy định.
 * Chỉ hủy những đơn chưa thanh toán thành công (chưa trừ kho), đồng thời hoàn lượt coupon nếu có.
 */
export async function cleanupExpiredPendingVnpayOrders(
  timeoutMinutes = DEFAULT_VNPAY_TIMEOUT_MINUTES,
) {
  const safeTimeout = Math.max(1, Number.parseInt(timeoutMinutes, 10) || 30);

  const [candidates] = await pool.query(
    `SELECT o.id
     FROM orders o
     JOIN payments p ON p.payment_id = (
       SELECT p2.payment_id
       FROM payments p2
       WHERE p2.order_id = o.id
       ORDER BY p2.created_at DESC, p2.payment_id DESC
       LIMIT 1
     )
     JOIN payment_methods pm ON pm.payment_method_id = p.payment_method_id
     WHERE o.status = 'PENDING'
       AND pm.code = 'VNPAY'
       AND p.status = 'PENDING'
       AND p.created_at < DATE_SUB(NOW(), INTERVAL ? MINUTE)
     LIMIT 100`,
    [safeTimeout],
  );

  let cancelledCount = 0;

  for (const row of candidates) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [orderRows] = await conn.query(
        `SELECT id, status, couponId FROM orders WHERE id = ? FOR UPDATE`,
        [row.id],
      );
      if (orderRows.length === 0) {
        await conn.rollback();
        continue;
      }

      const order = orderRows[0];
      const stillUnfinalized = await OrderModel.isUnfinalizedOnlinePendingOrder(
        conn,
        order.id,
        order.status,
      );
      if (!stillUnfinalized) {
        await conn.rollback();
        continue;
      }

      await conn.query(
        `UPDATE payments
         SET status = 'FAILED'
         WHERE order_id = ? AND status = 'PENDING'`,
        [order.id],
      );

      await conn.query(
        `UPDATE payment_ewallet_details ped
         JOIN payments p ON p.payment_id = ped.payment_id
         SET ped.response_code = COALESCE(ped.response_code, 'EXPIRED_TIMEOUT')
         WHERE p.order_id = ?`,
        [order.id],
      );

      await conn.query(
        `UPDATE orders SET status = 'CANCELLED' WHERE id = ? AND status = 'PENDING'`,
        [order.id],
      );

      await OrderModel.releaseCouponUsage(conn, order.couponId);

      await conn.commit();
      cancelledCount += 1;
    } catch (error) {
      await conn.rollback();
      console.error(`[CleanupJob] Lỗi hủy đơn VNPay #${row.id}:`, error);
    } finally {
      conn.release();
    }
  }

  return { cancelledCount };
}

/**
 * Dọn các session đã hết hạn hoặc đã revoke quá 7 ngày.
 */
export async function cleanupExpiredSessions() {
  const [result] = await pool.query(
    `DELETE FROM sessions
     WHERE expires_at < NOW()
        OR (revoked_at IS NOT NULL AND revoked_at < DATE_SUB(NOW(), INTERVAL 7 DAY))`,
  );
  return { deletedCount: Number(result.affectedRows || 0) };
}

export async function runCleanupCycle() {
  if (isCleanupRunning) {
    return null;
  }

  isCleanupRunning = true;
  try {
    const [orderRes, sessionRes] = await Promise.all([
      cleanupExpiredPendingVnpayOrders(),
      cleanupExpiredSessions(),
    ]);

    if (orderRes.cancelledCount > 0 || sessionRes.deletedCount > 0) {
      console.info(
        `[CleanupJob] Đã hủy ${orderRes.cancelledCount} đơn VNPay treo, dọn ${sessionRes.deletedCount} session hết hạn`,
      );
    }
    return { orderRes, sessionRes };
  } catch (error) {
    console.error("[CleanupJob] Lỗi chu kỳ dọn dữ liệu:", error);
    return null;
  } finally {
    isCleanupRunning = false;
  }
}

export function startCleanupJobs(intervalMs = DEFAULT_INTERVAL_MS) {
  if (cleanupTimer) {
    return cleanupTimer;
  }

  cleanupTimer = setInterval(() => {
    void runCleanupCycle();
  }, intervalMs);
  cleanupTimer.unref?.();
  return cleanupTimer;
}

export function stopCleanupJobs() {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}
