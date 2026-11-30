import * as ProductModel from "../models/ProductModel.js";

/**
 * Service lấy danh sách sản phẩm
 */
export async function getProducts(options = {}) {
  return ProductModel.getProducts(options);
}

/**
 * Service lấy chi tiết sản phẩm
 */
export async function getProductById(id) {
  const product = await ProductModel.getProductById(id);
  if (!product) {
    throw new Error("Không tìm thấy sản phẩm");
  }
  return product;
}

/**
 * Service tìm kiếm sản phẩm
 */
export async function searchProducts(keyword, page = 1, limit = 50, options = {}) {
  const trimmed = typeof keyword === "string" ? keyword.trim() : "";
  if (trimmed.length < 2) {
    throw new Error("Từ khóa tìm kiếm phải có ít nhất 2 ký tự");
  }
  if (trimmed.length > 200) {
    throw new Error("Từ khóa tìm kiếm không được vượt quá 200 ký tự");
  }
  return ProductModel.searchProducts(trimmed, page, limit, options);
}

/**
 * Service thêm sản phẩm mới
 */
export async function createProduct(productData) {
  const productId = await ProductModel.createProduct(productData);
  return ProductModel.getProductById(productId);
}

/**
 * Service cập nhật sản phẩm
 */
export async function updateProduct(id, data) {
  const product = await ProductModel.getProductById(id);
  if (!product) {
    throw new Error("Không tìm thấy sản phẩm");
  }

  await ProductModel.updateProduct(id, data);
  return ProductModel.getProductById(id);
}

/**
 * Service xóa sản phẩm
 */
export async function deleteProduct(id) {
  const product = await ProductModel.getProductById(id);
  if (!product) {
    throw new Error("Không tìm thấy sản phẩm");
  }

  return ProductModel.deleteProduct(id);
}

