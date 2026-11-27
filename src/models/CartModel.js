import { pool } from "../config/db.js";

/**
 * Lấy hoặc tạo giỏ hàng cho user
 */
export async function getOrCreateCart(userId) {
  const [carts] = await pool.query("SELECT * FROM carts WHERE userId = ?", [
    userId,
  ]);

  if (carts.length > 0) {
    return carts[0];
  }

  const [result] = await pool.query("INSERT INTO carts (userId) VALUES (?)", [
    userId,
  ]);

  const [newCart] = await pool.query("SELECT * FROM carts WHERE id = ?", [
    result.insertId,
  ]);

  return newCart[0];
}

/**
 * Lấy một dòng giỏ hàng theo (cartId, productId, variantId)
 */
export async function getCartItemByProduct(cartId, productId, variantId = null) {
  const query = variantId
    ? "SELECT * FROM cart_items WHERE cartId = ? AND productId = ? AND variantId = ? LIMIT 1"
    : "SELECT * FROM cart_items WHERE cartId = ? AND productId = ? AND variantId IS NULL LIMIT 1";
  const params = variantId
    ? [cartId, productId, variantId]
    : [cartId, productId];

  const [rows] = await pool.query(query, params);
  return rows[0] || null;
}

/**
 * Lấy chi tiết giỏ hàng với giá & tồn kho mới nhất từ DB
 */
export async function getCartDetails(cartId) {
  const [items] = await pool.query(
    `SELECT ci.id,
            ci.cartId,
            ci.productId,
            ci.variantId,
            ci.quantity,
            ci.unitPrice as savedUnitPrice,
            COALESCE(p.price, ci.unitPrice) as basePrice,
            (COALESCE(p.price, ci.unitPrice) + COALESCE(v.additionalPrice, 0)) as unitPrice,
            (COALESCE(p.price, ci.unitPrice) + COALESCE(v.additionalPrice, 0)) as finalPrice,
            (ci.quantity * (COALESCE(p.price, ci.unitPrice) + COALESCE(v.additionalPrice, 0))) as totalPrice,
            p.name as productName,
            p.description,
            p.imageUrl,
            COALESCE(p.isActive, 0) as isActive,
            COALESCE(i.quantity, 0) as stockQuantity,
            v.name as variantName,
            COALESCE(v.additionalPrice, 0) as variantPrice,
            (p.id IS NOT NULL AND COALESCE(p.price, ci.unitPrice) <> ci.unitPrice) as priceChanged
     FROM cart_items ci
     LEFT JOIN products p ON ci.productId = p.id
     LEFT JOIN variants v ON ci.variantId = v.id
     LEFT JOIN inventories i ON p.id = i.productId
     WHERE ci.cartId = ?
     ORDER BY ci.id DESC`,
    [cartId],
  );

  return items;
}

/**
 * Thêm sản phẩm vào giỏ hàng
 */
export async function addToCart(
  cartId,
  { productId, variantId, quantity, unitPrice },
) {
  const existingItem = await getCartItemByProduct(
    cartId,
    productId,
    variantId || null,
  );

  if (existingItem) {
    const newQuantity = Number(existingItem.quantity) + Number(quantity);
    await pool.query(
      "UPDATE cart_items SET quantity = ?, unitPrice = ? WHERE id = ?",
      [newQuantity, unitPrice, existingItem.id],
    );
    return existingItem.id;
  }

  const [result] = await pool.query(
    "INSERT INTO cart_items (cartId, productId, variantId, quantity, unitPrice) VALUES (?, ?, ?, ?, ?)",
    [cartId, productId, variantId || null, quantity, unitPrice],
  );

  return result.insertId;
}

/**
 * Lấy cart item thuộc về user kèm tồn kho & trạng thái sản phẩm
 */
export async function getCartItemWithStock(itemId, userId) {
  const [rows] = await pool.query(
    `SELECT ci.*,
            p.name as productName,
            COALESCE(p.isActive, 0) as isActive,
            COALESCE(i.quantity, 0) as stockQuantity
     FROM cart_items ci
     JOIN carts c ON ci.cartId = c.id
     LEFT JOIN products p ON ci.productId = p.id
     LEFT JOIN inventories i ON p.id = i.productId
     WHERE ci.id = ? AND c.userId = ?
     LIMIT 1`,
    [itemId, userId],
  );
  return rows[0] || null;
}

/**
 * Cập nhật số lượng sản phẩm trong giỏ
 */
export async function updateCartItem(itemId, quantity) {
  const [result] = await pool.query(
    "UPDATE cart_items SET quantity = ? WHERE id = ?",
    [quantity, itemId],
  );
  return result.affectedRows > 0;
}

/**
 * Xóa sản phẩm khỏi giỏ
 */
export async function removeFromCart(itemId) {
  const [result] = await pool.query("DELETE FROM cart_items WHERE id = ?", [
    itemId,
  ]);
  return result.affectedRows > 0;
}

/**
 * Xóa toàn bộ sản phẩm trong giỏ
 */
export async function clearCart(cartId) {
  const [result] = await pool.query("DELETE FROM cart_items WHERE cartId = ?", [
    cartId,
  ]);
  return result.affectedRows > 0;
}

/**
 * Kiểm tra cart item có tồn tại và thuộc về user không
 */
export async function verifyCartItemOwner(itemId, userId) {
  const [rows] = await pool.query(
    `SELECT ci.id
     FROM cart_items ci
     JOIN carts c ON ci.cartId = c.id
     WHERE ci.id = ? AND c.userId = ?`,
    [itemId, userId],
  );
  return rows.length > 0;
}

/**
 * Tính tổng tiền giỏ hàng theo giá mới nhất từ DB
 */
export async function calculateCartTotal(cartId) {
  const [result] = await pool.query(
    `SELECT SUM(ci.quantity * (COALESCE(p.price, ci.unitPrice) + COALESCE(v.additionalPrice, 0))) as total
     FROM cart_items ci
     LEFT JOIN products p ON ci.productId = p.id
     LEFT JOIN variants v ON ci.variantId = v.id
     WHERE ci.cartId = ? AND COALESCE(p.isActive, 1) <> 0`,
    [cartId],
  );
  return Number(result[0]?.total || 0);
}

/**
 * Lấy giỏ hàng của user
 */
export async function getCart(userId) {
  const cart = await getOrCreateCart(userId);
  const items = await getCartDetails(cart.id);
  const totalAmount = items.reduce(
    (sum, item) => sum + Number(item.totalPrice || 0),
    0,
  );

  return {
    id: cart.id,
    userId: cart.userId,
    items,
    totalAmount,
    itemCount: items.length,
  };
}