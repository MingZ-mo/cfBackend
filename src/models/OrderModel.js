import { pool } from "../config/db.js";

const ALLOWED_STATUS_TRANSITIONS = {
  PENDING: new Set(["PAID", "SHIPPING", "COMPLETED", "CANCELLED"]),
  PAID: new Set(["SHIPPING", "COMPLETED", "CANCELLED"]),
  SHIPPING: new Set(["COMPLETED", "CANCELLED"]),
  COMPLETED: new Set([]),
  CANCELLED: new Set([]),
};

const PAYMENT_METHOD_TO_RECEIPT = {
  CASH: "cash",
  CARD: "credit_card",
  MOMO: "momo",
  VNPAY: "vnpay",
  PAYPAL: "paypal",
};

let snapshotColumnsPromise = null;

async function ensureOrderSnapshotColumns() {
  if (!snapshotColumnsPromise) {
    snapshotColumnsPromise = (async () => {
      const checks = [
        {
          table: "orders",
          column: "receiverName",
          ddl: "ALTER TABLE orders ADD COLUMN receiverName VARCHAR(191) NULL AFTER shipAddress",
        },
        {
          table: "orders",
          column: "receiverPhone",
          ddl: "ALTER TABLE orders ADD COLUMN receiverPhone VARCHAR(30) NULL AFTER receiverName",
        },
        {
          table: "order_items",
          column: "productName",
          ddl: "ALTER TABLE order_items ADD COLUMN productName VARCHAR(191) NULL AFTER variantId",
        },
        {
          table: "order_items",
          column: "variantName",
          ddl: "ALTER TABLE order_items ADD COLUMN variantName VARCHAR(191) NULL AFTER productName",
        },
        {
          table: "order_items",
          column: "imageUrl",
          ddl: "ALTER TABLE order_items ADD COLUMN imageUrl VARCHAR(255) NULL AFTER variantName",
        },
      ];

      for (const item of checks) {
        const [rows] = await pool.query(
          `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
           LIMIT 1`,
          [item.table, item.column],
        );
        if (rows.length === 0) {
          await pool.query(item.ddl);
        }
      }

      // Nới rộng độ chính xác cột amount để không tràn khi đơn hàng >= 100 triệu
      const precisionChecks = [
        {
          table: "receipts",
          column: "amount",
          minPrecision: 18,
          ddl: "ALTER TABLE receipts MODIFY COLUMN amount DECIMAL(18,2) NOT NULL",
        },
        {
          table: "payments",
          column: "amount",
          minPrecision: 18,
          ddl: "ALTER TABLE payments MODIFY COLUMN amount DECIMAL(18,2) NOT NULL",
        },
      ];

      for (const item of precisionChecks) {
        const [rows] = await pool.query(
          `SELECT NUMERIC_PRECISION
           FROM INFORMATION_SCHEMA.COLUMNS
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?
           LIMIT 1`,
          [item.table, item.column],
        );
        if (
          rows.length > 0 &&
          Number(rows[0].NUMERIC_PRECISION || 0) < item.minPrecision
        ) {
          await pool.query(item.ddl);
        }
      }
    })().catch((err) => {
      snapshotColumnsPromise = null;
      throw err;
    });
  }
  return snapshotColumnsPromise;
}

async function getLatestPaymentForOrder(conn, orderId, forUpdate = false) {
  const lockClause = forUpdate ? " FOR UPDATE" : "";
  const [paymentRows] = await conn.query(
    `SELECT p.payment_id, p.order_id, p.payment_method_id, p.amount, p.status,
            pm.code AS payment_method_code, pm.name AS payment_method_name
     FROM payments p
     JOIN payment_methods pm ON p.payment_method_id = pm.payment_method_id
     WHERE p.order_id = ?
     ORDER BY p.created_at DESC, p.payment_id DESC
     LIMIT 1${lockClause}`,
    [orderId],
  );
  return paymentRows[0] || null;
}

/**
 * Kiểm tra đơn PENDING có phải đơn thanh toán online chưa thu tiền (chưa trừ kho) hay không.
 */
async function isUnfinalizedOnlinePendingOrder(conn, orderId, orderStatus) {
  if (orderStatus !== "PENDING") {
    return false;
  }

  const latestPayment = await getLatestPaymentForOrder(conn, orderId);
  if (!latestPayment) {
    return false;
  }

  return (
    latestPayment.payment_method_code === "VNPAY" &&
    latestPayment.status !== "SUCCESS"
  );
}

/**
 * Trừ tồn kho nguyên tử và dọn giỏ hàng tương ứng cho đơn hàng online vừa thanh toán/xác nhận.
 */
async function deductInventoryAndClearCartForOrder(conn, orderId, userId) {
  const [items] = await conn.query(
    `SELECT productId, variantId, quantity FROM order_items WHERE orderId = ?`,
    [orderId],
  );

  for (const item of items) {
    const [inventory] = await conn.query(
      `SELECT quantity FROM inventories WHERE productId = ? FOR UPDATE`,
      [item.productId],
    );

    if (!inventory.length || Number(inventory[0].quantity) < Number(item.quantity)) {
      throw new Error(
        `Sản phẩm ID ${item.productId} không đủ hàng trong kho để xác nhận đơn`,
      );
    }

    const [stockUpdate] = await conn.query(
      `UPDATE inventories
       SET quantity = quantity - ?
       WHERE productId = ? AND quantity >= ?`,
      [item.quantity, item.productId, item.quantity],
    );

    if (stockUpdate.affectedRows === 0) {
      throw new Error(
        `Sản phẩm ID ${item.productId} không đủ hàng trong kho để xác nhận đơn`,
      );
    }
  }

  const [carts] = await conn.query(`SELECT id FROM carts WHERE userId = ?`, [
    userId,
  ]);

  if (carts.length > 0) {
    const cartId = carts[0].id;

    for (const item of items) {
      let cartItems;

      if (item.variantId) {
        [cartItems] = await conn.query(
          `SELECT id, quantity FROM cart_items
           WHERE cartId = ? AND productId = ? AND variantId = ?
           LIMIT 1`,
          [cartId, item.productId, item.variantId],
        );
      } else {
        [cartItems] = await conn.query(
          `SELECT id, quantity FROM cart_items
           WHERE cartId = ? AND productId = ? AND variantId IS NULL
           LIMIT 1`,
          [cartId, item.productId],
        );
      }

      if (!cartItems.length) {
        continue;
      }

      const cartItem = cartItems[0];
      const newQuantity = Number(cartItem.quantity) - Number(item.quantity);

      if (newQuantity <= 0) {
        await conn.query(`DELETE FROM cart_items WHERE id = ?`, [cartItem.id]);
      } else {
        await conn.query(`UPDATE cart_items SET quantity = ? WHERE id = ?`, [
          newQuantity,
          cartItem.id,
        ]);
      }
    }
  }
}

async function restockOrderItems(conn, orderId) {
  const [items] = await conn.query(
    `SELECT productId, quantity FROM order_items WHERE orderId = ?`,
    [orderId],
  );

  for (const item of items) {
    await conn.query(
      `UPDATE inventories
       SET quantity = quantity + ?
       WHERE productId = ?`,
      [item.quantity, item.productId],
    );
  }
}

async function syncPaymentAndReceiptOnPaidOrCompleted(
  conn,
  { orderId, totalAmount, preferredPayment = null, responseCode = "ADMIN_CONFIRMED" },
) {
  const payment =
    preferredPayment || (await getLatestPaymentForOrder(conn, orderId, true));

  let paymentId = payment?.payment_id || null;
  let receiptMethod = payment
    ? PAYMENT_METHOD_TO_RECEIPT[payment.payment_method_code] || "cash"
    : "cash";
  let receiptAmount = payment ? payment.amount : totalAmount;

  if (payment) {
    if (payment.status === "PENDING") {
      await conn.query(
        `UPDATE payments SET status = 'SUCCESS' WHERE payment_id = ?`,
        [payment.payment_id],
      );

      if (["VNPAY", "MOMO", "PAYPAL"].includes(payment.payment_method_code)) {
        await conn.query(
          `UPDATE payment_ewallet_details
           SET response_code = COALESCE(response_code, ?),
               paid_at = NOW()
           WHERE payment_id = ?`,
          [responseCode, payment.payment_id],
        );
      }
    }
  } else {
    const [cashMethods] = await conn.query(
      `SELECT payment_method_id
       FROM payment_methods
       WHERE code = 'CASH' AND is_active = 1
       LIMIT 1`,
    );

    if (cashMethods.length > 0) {
      const [insertedPayment] = await conn.query(
        `INSERT INTO payments (order_id, payment_method_id, amount, currency, status)
         VALUES (?, ?, ?, 'VND', 'SUCCESS')`,
        [orderId, cashMethods[0].payment_method_id, totalAmount],
      );
      paymentId = insertedPayment.insertId;
      receiptMethod = "cash";
      receiptAmount = totalAmount;
    }
  }

  const [existingReceipt] = await conn.query(
    `SELECT id FROM receipts WHERE order_id = ? LIMIT 1 FOR UPDATE`,
    [orderId],
  );

  if (existingReceipt.length === 0) {
    await conn.query(
      `INSERT INTO receipts (payment_id, amount, order_id, payment_method, description, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())`,
      [
        paymentId,
        receiptAmount,
        orderId,
        receiptMethod,
        `Biên nhận thanh toán đơn hàng #${orderId}`,
      ],
    );
  }
}

class OrderModel {
  static async cancelOrderInTransaction(conn, orderId, userId, options = {}) {
    const { restock = undefined } = options;

    const [orderRows] = await conn.query(
      `SELECT * FROM orders
       WHERE id = ? AND userId = ? AND status = 'PENDING'
       FOR UPDATE`,
      [orderId, userId],
    );

    if (orderRows.length === 0) {
      throw new Error("Không thể hủy đơn hàng này");
    }

    const order = orderRows[0];
    const unfinalizedOnline = await isUnfinalizedOnlinePendingOrder(
      conn,
      orderId,
      order.status,
    );
    const shouldRestock =
      restock !== undefined ? Boolean(restock) : !unfinalizedOnline;

    if (shouldRestock) {
      await restockOrderItems(conn, orderId);
    }

    await conn.query(
      `UPDATE payments
       SET status = CASE
         WHEN status = 'PENDING' THEN 'FAILED'
         WHEN status = 'SUCCESS' THEN 'REFUNDED'
         ELSE status
       END
       WHERE order_id = ? AND status IN ('PENDING', 'SUCCESS')`,
      [orderId],
    );

    await conn.query(`UPDATE orders SET status = 'CANCELLED' WHERE id = ?`, [
      orderId,
    ]);

    return true;
  }

  // Tạo đơn hàng mới từ cart items (tính lại giá & trừ kho nguyên tử từ DB)
  static async createOrder(userId, orderData, cartItems, options = {}) {
    await ensureOrderSnapshotColumns();
    const { finalizeSale = true } = options;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const resolvedItems = [];
      let subtotal = 0;

      for (const item of cartItems) {
        const qty = Number(item.quantity);
        if (!Number.isInteger(qty) || qty < 1) {
          throw new Error("Số lượng sản phẩm phải là số nguyên dương");
        }

        const variantId = item.variantId ? Number(item.variantId) : null;
        const [rows] = await conn.query(
          `SELECT p.id, p.name, p.price, p.imageUrl, p.isActive,
                  v.id as variantId, v.name as variantName, v.additionalPrice,
                  i.quantity as stockQuantity
           FROM products p
           LEFT JOIN variants v ON v.id = ? AND v.productId = p.id
           LEFT JOIN inventories i ON i.productId = p.id
           WHERE p.id = ?
           FOR UPDATE`,
          [variantId, item.productId],
        );

        if (rows.length === 0) {
          throw new Error(`Không tìm thấy sản phẩm ID ${item.productId}`);
        }

        const productRow = rows[0];
        if (Number(productRow.isActive) === 0) {
          throw new Error(`Sản phẩm "${productRow.name}" đã ngừng kinh doanh`);
        }

        if (variantId && !productRow.variantId) {
          throw new Error(
            `Biến thể không hợp lệ cho sản phẩm "${productRow.name}"`,
          );
        }

        const currentStock = Number(productRow.stockQuantity || 0);
        if (currentStock < qty) {
          throw new Error(
            `Sản phẩm "${productRow.name}" không đủ hàng trong kho (còn ${currentStock})`,
          );
        }

        const actualUnitPrice =
          Number(productRow.price || 0) +
          Number(productRow.additionalPrice || 0);

        subtotal += actualUnitPrice * qty;
        resolvedItems.push({
          ...item,
          variantId,
          quantity: qty,
          unitPrice: actualUnitPrice,
          productName: productRow.name,
          variantName: productRow.variantName || null,
          imageUrl: productRow.imageUrl || null,
        });
      }

      // Kiểm tra chặt chẽ coupon và tính tổng tiền không âm
      let totalAmount = Math.max(0, Math.round(subtotal));
      let verifiedCouponId = null;

      if (orderData.couponId) {
        const [coupon] = await conn.query(
          `SELECT id, discountPercent
           FROM coupons
           WHERE id = ? AND isActive = 1 AND validFrom <= NOW() AND validUntil >= NOW()`,
          [orderData.couponId],
        );

        if (coupon.length === 0) {
          throw new Error("Mã giảm giá không hợp lệ hoặc đã hết hạn");
        }

        verifiedCouponId = coupon[0].id;
        const discount = Math.min(
          totalAmount,
          Math.round((totalAmount * Number(coupon[0].discountPercent)) / 100),
        );
        totalAmount = Math.max(0, totalAmount - discount);
      }

      const [order] = await conn.query(
        `INSERT INTO orders (userId, totalAmount, orderDate, shipAddress, receiverName, receiverPhone, address_id, status, couponId)
         VALUES (?, ?, NOW(), ?, ?, ?, ?, 'PENDING', ?)`,
        [
          userId,
          totalAmount,
          orderData.shipAddress || null,
          orderData.receiverName || null,
          orderData.receiverPhone || null,
          orderData.addressId || null,
          verifiedCouponId,
        ],
      );

      const orderId = order.insertId;

      for (const item of resolvedItems) {
        await conn.query(
          `INSERT INTO order_items (orderId, productId, variantId, productName, variantName, imageUrl, quantity, unitPrice)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            orderId,
            item.productId,
            item.variantId,
            item.productName,
            item.variantName,
            item.imageUrl,
            item.quantity,
            item.unitPrice,
          ],
        );

        if (!finalizeSale) {
          continue;
        }

        // Trừ kho nguyên tử chống bán âm kho
        const [stockUpdate] = await conn.query(
          `UPDATE inventories
           SET quantity = quantity - ?
           WHERE productId = ? AND quantity >= ?`,
          [item.quantity, item.productId, item.quantity],
        );

        if (stockUpdate.affectedRows === 0) {
          throw new Error(
            `Sản phẩm "${item.productName}" không đủ hàng trong kho`,
          );
        }

        const newCartQuantity = item.cartQuantity - item.quantity;
        if (newCartQuantity <= 0) {
          await conn.query(`DELETE FROM cart_items WHERE id = ?`, [
            item.cartItemId,
          ]);
        } else {
          await conn.query(`UPDATE cart_items SET quantity = ? WHERE id = ?`, [
            newCartQuantity,
            item.cartItemId,
          ]);
        }
      }

      if (finalizeSale) {
        const [cashMethods] = await conn.query(
          `SELECT payment_method_id
           FROM payment_methods
           WHERE code = 'CASH' AND is_active = 1
           LIMIT 1`,
        );

        if (cashMethods.length > 0) {
          await conn.query(
            `INSERT INTO payments (order_id, payment_method_id, amount, currency, status)
             VALUES (?, ?, ?, 'VND', 'PENDING')`,
            [orderId, cashMethods[0].payment_method_id, totalAmount],
          );
        }
      }

      await conn.commit();
      return orderId;
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  }

  // Finalize đơn hàng sau khi thanh toán online thành công (idempotent + trừ kho nguyên tử)
  static async finalizeOrderAfterPayment(conn, orderId, options = {}) {
    const { targetStatus = "COMPLETED" } = options;
    const [orderRows] = await conn.query(
      `SELECT id, userId, status FROM orders WHERE id = ? FOR UPDATE`,
      [orderId],
    );

    if (orderRows.length === 0) {
      throw new Error("Không tìm thấy đơn hàng");
    }

    const order = orderRows[0];

    if (order.status === "COMPLETED") {
      return { alreadyFinalized: true };
    }

    if (order.status === "CANCELLED") {
      throw new Error("Đơn hàng đã bị hủy, không thể finalize");
    }

    await deductInventoryAndClearCartForOrder(conn, orderId, order.userId);

    await conn.query(`UPDATE orders SET status = ? WHERE id = ?`, [
      targetStatus,
      orderId,
    ]);

    return { alreadyFinalized: false };
  }

  // Lấy danh sách đơn hàng của user
  static async getOrdersByUser(userId, page = 1, limit = 10) {
    const offset = (page - 1) * limit;
    const [orders] = await pool.query(
      `SELECT o.id, o.totalAmount, o.orderDate, o.status, o.couponId, o.shipAddress,
              (SELECT COUNT(*) FROM orders WHERE userId = ?) as total_count
       FROM orders o
       WHERE o.userId = ?
       ORDER BY o.orderDate DESC
       LIMIT ? OFFSET ?`,
      [userId, userId, limit, offset],
    );
    return orders;
  }

  // Lấy chi tiết đơn hàng (ưu tiên snapshot lưu tại thời điểm đặt)
  static async getOrderById(orderId, userId = null) {
    await ensureOrderSnapshotColumns();
    let query = `SELECT o.*,
                        COALESCE(o.receiverName, u.name) as customerName,
                        u.email,
                        COALESCE(o.receiverPhone, u.phoneNumber) as phoneNumber,
                        lp.payment_id AS paymentId,
                        lp.status AS paymentStatus,
                        lpm.code AS paymentMethodCode,
                        lpm.name AS paymentMethodName
                 FROM orders o
                 JOIN users u ON o.userId = u.id
                 LEFT JOIN payments lp ON lp.payment_id = (
                   SELECT p2.payment_id
                   FROM payments p2
                   WHERE p2.order_id = o.id
                   ORDER BY p2.created_at DESC, p2.payment_id DESC
                   LIMIT 1
                 )
                 LEFT JOIN payment_methods lpm ON lpm.payment_method_id = lp.payment_method_id
                 WHERE o.id = ?`;
    const params = [orderId];

    if (userId) {
      query += ` AND o.userId = ?`;
      params.push(userId);
    }

    const [order] = await pool.query(query, params);

    if (order.length === 0) return null;

    const [items] = await pool.query(
      `SELECT oi.*,
              COALESCE(oi.productName, p.name) as productName,
              COALESCE(oi.imageUrl, p.imageUrl) as imageUrl,
              COALESCE(oi.variantName, v.name) as variantName
       FROM order_items oi
       LEFT JOIN products p ON oi.productId = p.id
       LEFT JOIN variants v ON oi.variantId = v.id
       WHERE oi.orderId = ?`,
      [orderId],
    );

    return {
      ...order[0],
      items,
    };
  }

  // Hủy đơn hàng (chỉ cho phép hủy đơn PENDING)
  static async cancelOrder(orderId, userId, options = {}) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      await OrderModel.cancelOrderInTransaction(conn, orderId, userId, options);

      await conn.commit();
      return true;
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  }

  // Admin: Lấy tất cả đơn hàng
  static async getAllOrders(page = 1, limit = 10, status = null) {
    await ensureOrderSnapshotColumns();
    const offset = (page - 1) * limit;
    let query = `SELECT o.id, o.totalAmount, o.orderDate, o.status, o.couponId, o.shipAddress,
                        COALESCE(o.receiverName, u.name) as customerName,
                        u.email,
                        COALESCE(o.receiverPhone, u.phoneNumber) as phoneNumber,
                        lp.payment_id AS paymentId,
                        lp.status AS paymentStatus,
                        lpm.code AS paymentMethodCode,
                        lpm.name AS paymentMethodName,
                        (SELECT COUNT(*) FROM orders ${status ? "WHERE status = ?" : ""
      }) as total_count
                 FROM orders o
                 JOIN users u ON o.userId = u.id
                 LEFT JOIN payments lp ON lp.payment_id = (
                   SELECT p2.payment_id
                   FROM payments p2
                   WHERE p2.order_id = o.id
                   ORDER BY p2.created_at DESC, p2.payment_id DESC
                   LIMIT 1
                 )
                 LEFT JOIN payment_methods lpm ON lpm.payment_method_id = lp.payment_method_id`;
    const params = [];

    if (status) {
      query += ` WHERE o.status = ?`;
      params.push(status, status);
    }

    query += ` ORDER BY o.orderDate DESC LIMIT ? OFFSET ?`;
    params.push(limit, offset);

    const [orders] = await pool.query(query, params);
    if (orders.length === 0) {
      return orders;
    }

    const orderIds = orders.map((order) => order.id);
    const placeholders = orderIds.map(() => "?").join(", ");
    const [allItems] = await pool.query(
      `SELECT oi.*,
              COALESCE(oi.productName, p.name) as productName,
              COALESCE(oi.imageUrl, p.imageUrl) as imageUrl,
              COALESCE(oi.variantName, v.name) as variantName
       FROM order_items oi
       LEFT JOIN products p ON oi.productId = p.id
       LEFT JOIN variants v ON oi.variantId = v.id
       WHERE oi.orderId IN (${placeholders})
       ORDER BY oi.id ASC`,
      orderIds,
    );

    const itemsByOrderId = new Map();
    for (const item of allItems) {
      if (!itemsByOrderId.has(item.orderId)) {
        itemsByOrderId.set(item.orderId, []);
      }
      itemsByOrderId.get(item.orderId).push(item);
    }

    for (const order of orders) {
      order.items = itemsByOrderId.get(order.id) || [];
    }

    return orders;
  }

  // Admin: Cập nhật trạng thái đơn hàng theo ma trận chuyển trạng thái hợp lệ
  static async updateOrderStatus(orderId, newStatus) {
    await ensureOrderSnapshotColumns();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [order] = await conn.query(
        `SELECT id, userId, status, totalAmount FROM orders WHERE id = ? FOR UPDATE`,
        [orderId],
      );

      if (order.length === 0) {
        throw new Error("Không tìm thấy đơn hàng");
      }

      const currentOrder = order[0];
      const oldStatus = currentOrder.status;
      const totalAmount = currentOrder.totalAmount;

      if (oldStatus === newStatus) {
        throw new Error(`Đơn hàng đã ở trạng thái ${newStatus}`);
      }

      const allowedNext = ALLOWED_STATUS_TRANSITIONS[oldStatus];
      if (!allowedNext || !allowedNext.has(newStatus)) {
        throw new Error(
          `Không thể chuyển trạng thái đơn hàng từ ${oldStatus} sang ${newStatus}`,
        );
      }

      const unfinalizedOnline = await isUnfinalizedOnlinePendingOrder(
        conn,
        orderId,
        oldStatus,
      );

      if (newStatus === "CANCELLED") {
        // Chỉ hoàn kho khi hủy nếu đơn đó đã thực sự trừ kho trước đó
        if (!unfinalizedOnline) {
          await restockOrderItems(conn, orderId);
        }

        await conn.query(
          `UPDATE payments
           SET status = CASE
             WHEN status = 'PENDING' THEN 'FAILED'
             WHEN status = 'SUCCESS' THEN 'REFUNDED'
             ELSE status
           END
           WHERE order_id = ? AND status IN ('PENDING', 'SUCCESS')`,
          [orderId],
        );
      } else {
        if (unfinalizedOnline) {
          await deductInventoryAndClearCartForOrder(
            conn,
            orderId,
            currentOrder.userId,
          );
        }

        if (newStatus === "PAID" || newStatus === "COMPLETED") {
          await syncPaymentAndReceiptOnPaidOrCompleted(conn, {
            orderId,
            totalAmount,
          });
        }
      }

      await conn.query(`UPDATE orders SET status = ? WHERE id = ?`, [
        newStatus,
        orderId,
      ]);

      await conn.commit();
      return true;
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  }

  static isUnfinalizedOnlinePendingOrder = isUnfinalizedOnlinePendingOrder;
  static deductInventoryAndClearCartForOrder =
    deductInventoryAndClearCartForOrder;
  static restockOrderItems = restockOrderItems;
  static syncPaymentAndReceiptOnPaidOrCompleted =
    syncPaymentAndReceiptOnPaidOrCompleted;
  static ensureOrderSnapshotColumns = ensureOrderSnapshotColumns;

  static async createOrderFromExisting(order, items) {
    await ensureOrderSnapshotColumns();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const resolvedItems = [];
      let subtotal = 0;

      for (const item of items) {
        const qty = Number(item.quantity);
        if (!Number.isInteger(qty) || qty < 1) {
          throw new Error("Số lượng sản phẩm không hợp lệ");
        }

        const variantId = item.variantId ? Number(item.variantId) : null;
        const [rows] = await conn.query(
          `SELECT p.id, p.name, p.price, p.imageUrl, p.isActive,
                  v.id as variantId, v.name as variantName, v.additionalPrice,
                  i.quantity as stockQuantity
           FROM products p
           LEFT JOIN variants v ON v.id = ? AND v.productId = p.id
           LEFT JOIN inventories i ON i.productId = p.id
           WHERE p.id = ?
           FOR UPDATE`,
          [variantId, item.productId],
        );

        if (rows.length === 0 || Number(rows[0].isActive) === 0) {
          throw new Error(
            `Sản phẩm "${item.productName || item.productId}" hiện không còn kinh doanh`,
          );
        }

        const productRow = rows[0];
        if (variantId && !productRow.variantId) {
          throw new Error(
            `Biến thể của sản phẩm "${productRow.name}" không còn tồn tại`,
          );
        }

        const currentStock = Number(productRow.stockQuantity || 0);
        if (currentStock < qty) {
          throw new Error(
            `Sản phẩm "${productRow.name}" không đủ hàng trong kho (còn ${currentStock})`,
          );
        }

        const unitPrice =
          Number(productRow.price || 0) +
          Number(productRow.additionalPrice || 0);
        subtotal += unitPrice * qty;

        resolvedItems.push({
          productId: item.productId,
          variantId,
          productName: productRow.name,
          variantName: productRow.variantName || null,
          imageUrl: productRow.imageUrl || null,
          quantity: qty,
          unitPrice,
        });
      }

      let totalAmount = Math.max(0, Math.round(subtotal));
      let verifiedCouponId = null;

      if (order.couponId) {
        const [coupon] = await conn.query(
          `SELECT id, discountPercent
           FROM coupons
           WHERE id = ? AND isActive = 1 AND validFrom <= NOW() AND validUntil >= NOW()`,
          [order.couponId],
        );

        if (coupon.length > 0) {
          verifiedCouponId = coupon[0].id;
          const discount = Math.min(
            totalAmount,
            Math.round((totalAmount * Number(coupon[0].discountPercent)) / 100),
          );
          totalAmount = Math.max(0, totalAmount - discount);
        }
      }

      const [newOrder] = await conn.query(
        `INSERT INTO orders (userId, totalAmount, orderDate, shipAddress, receiverName, receiverPhone, address_id, status, couponId)
         VALUES (?, ?, NOW(), ?, ?, ?, ?, 'PENDING', ?)`,
        [
          order.userId,
          totalAmount,
          order.shipAddress || null,
          order.receiverName || null,
          order.receiverPhone || null,
          order.address_id || null,
          verifiedCouponId,
        ],
      );

      const newOrderId = newOrder.insertId;

      for (const item of resolvedItems) {
        await conn.query(
          `INSERT INTO order_items (orderId, productId, variantId, productName, variantName, imageUrl, quantity, unitPrice)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newOrderId,
            item.productId,
            item.variantId,
            item.productName,
            item.variantName,
            item.imageUrl,
            item.quantity,
            item.unitPrice,
          ],
        );
      }

      await conn.commit();
      return newOrderId;
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }
  }
}

export default OrderModel;
