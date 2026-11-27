import * as CartModel from "../models/CartModel.js";
import * as ProductModel from "../models/ProductModel.js";
import VariantModel from "../models/VariantModel.js";

/**
 * Service xem giỏ hàng
 */
export async function getCart(userId) {
  const cart = await CartModel.getOrCreateCart(userId);
  const items = await CartModel.getCartDetails(cart.id);
  const total = await CartModel.calculateCartTotal(cart.id);

  return {
    id: cart.id,
    items,
    total,
    itemCount: items.length,
  };
}

/**
 * Service thêm sản phẩm vào giỏ
 */
export async function addToCart(userId, { productId, variantId, quantity }) {
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1) {
    throw new Error("Số lượng phải là số nguyên dương");
  }

  // Kiểm tra sản phẩm tồn tại & còn kinh doanh
  const product = await ProductModel.getProductById(productId);
  if (!product) {
    throw new Error("Sản phẩm không tồn tại");
  }
  if (Number(product.isActive) === 0) {
    throw new Error("Sản phẩm hiện đã ngừng kinh doanh");
  }

  // Kiểm tra variant nếu có
  const normalizedVariantId = variantId ? parseInt(variantId, 10) : null;
  if (normalizedVariantId) {
    const variants = await VariantModel.getVariantsByProductId(productId);
    const variant = variants.find((v) => v.id === normalizedVariantId);
    if (!variant) {
      throw new Error("Biến thể không tồn tại");
    }
  }

  // Kiểm tra tồn kho khả dụng (gồm cả số lượng đã nằm sẵn trong giỏ)
  const cart = await CartModel.getOrCreateCart(userId);
  const existingItem = await CartModel.getCartItemByProduct(
    cart.id,
    productId,
    normalizedVariantId,
  );
  const currentInCart = Number(existingItem?.quantity || 0);
  const availableStock = Number(product.stockQuantity || 0);

  if (availableStock <= 0) {
    throw new Error("Sản phẩm đã hết hàng");
  }
  if (currentInCart + qty > availableStock) {
    throw new Error(
      `Số lượng trong giỏ vượt quá tồn kho khả dụng (còn ${availableStock} sản phẩm)`,
    );
  }

  // Lưu giá gốc hiện tại của sản phẩm (variant additionalPrice được cộng động khi đọc/tạo đơn)
  await CartModel.addToCart(cart.id, {
    productId,
    variantId: normalizedVariantId,
    quantity: qty,
    unitPrice: product.price,
  });

  return getCart(userId);
}

/**
 * Service cập nhật số lượng sản phẩm
 */
export async function updateCartItem(userId, itemId, quantity) {
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1) {
    throw new Error("Số lượng phải là số nguyên dương");
  }

  const cartItem = await CartModel.getCartItemWithStock(itemId, userId);
  if (!cartItem) {
    throw new Error("Không tìm thấy sản phẩm trong giỏ hàng");
  }
  if (Number(cartItem.isActive) === 0) {
    throw new Error("Sản phẩm này đã ngừng kinh doanh");
  }

  const availableStock = Number(cartItem.stockQuantity || 0);
  if (qty > availableStock) {
    throw new Error(
      `Số lượng yêu cầu vượt quá tồn kho khả dụng (còn ${availableStock} sản phẩm)`,
    );
  }

  await CartModel.updateCartItem(itemId, qty);
  return getCart(userId);
}

/**
 * Service xóa sản phẩm khỏi giỏ
 */
export async function removeFromCart(userId, itemId) {
  const isOwner = await CartModel.verifyCartItemOwner(itemId, userId);
  if (!isOwner) {
    throw new Error("Không tìm thấy sản phẩm trong giỏ hàng");
  }

  await CartModel.removeFromCart(itemId);
  return getCart(userId);
}

/**
 * Service xóa toàn bộ giỏ hàng
 */
export async function clearCart(userId) {
  const cart = await CartModel.getOrCreateCart(userId);
  await CartModel.clearCart(cart.id);
  return getCart(userId);
}
