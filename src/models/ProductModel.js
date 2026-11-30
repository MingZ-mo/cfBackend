import { pool } from "../config/db.js";
import {
  buildParameterizedInsert,
  buildParameterizedUpdate,
} from "../utils/sqlHelpers.js";

const ALLOWED_PRODUCT_COLUMNS = [
  "name",
  "description",
  "price",
  "imageUrl",
  "categoryId",
  "supplierId",
  "isActive",
];

const PRODUCT_BASE_SELECT = `
  SELECT
    p.id,
    p.name,
    p.description,
    p.price,
    p.imageUrl,
    p.categoryId,
    p.supplierId,
    p.isActive,
    c.name as categoryName,
    s.name as supplierName,
    s.code as supplierCode,
    i.quantity as stockQuantity,
    latest_import.unit_price as costPrice,
    latest_import.unit_price as cost_price
  FROM products p
  LEFT JOIN categories c ON p.categoryId = c.id
  LEFT JOIN suppliers s ON p.supplierId = s.id
  LEFT JOIN inventories i ON p.id = i.productId
  LEFT JOIN (
    SELECT detail.product_id_imports, detail.unit_price
    FROM import_details detail
    INNER JOIN (
      SELECT product_id_imports, MAX(id) AS latest_detail_id
      FROM import_details
      GROUP BY product_id_imports
    ) latest
      ON latest.latest_detail_id = detail.id
  ) latest_import
    ON latest_import.product_id_imports = p.id
`;

const escapeLikePattern = (value) =>
  String(value || "").replace(/[\\%_]/g, "\\$&");

/**
 * Gắn danh sách variants theo batch (2-step query) để tránh N+1 và giữ nguyên phân trang.
 */
async function attachVariantsToProducts(products) {
  if (!Array.isArray(products) || products.length === 0) {
    return products;
  }

  const productIds = products.map((product) => product.id);
  const placeholders = productIds.map(() => "?").join(", ");
  const [variantRows] = await pool.query(
    `SELECT
       id,
       productId,
       name,
       additionalPrice
     FROM variants
     WHERE productId IN (${placeholders})
     ORDER BY id ASC`,
    productIds,
  );

  const variantsByProductId = new Map();
  for (const variant of variantRows) {
    if (!variantsByProductId.has(variant.productId)) {
      variantsByProductId.set(variant.productId, []);
    }
    variantsByProductId.get(variant.productId).push(variant);
  }

  for (const product of products) {
    const basePrice = Number(product.price || 0);
    const productVariants = variantsByProductId.get(product.id) || [];
    product.variants = productVariants.map(
      ({ id, name, additionalPrice }) => ({
        id,
        name,
        additionalPrice,
        finalPrice: basePrice + Number(additionalPrice || 0),
      }),
    );
  }

  return products;
}

/**
 * Lấy danh sách tất cả sản phẩm
 */
export async function getProducts(options = {}) {
  const { activeOnly = false } = options;
  const whereClause = activeOnly ? "WHERE p.isActive = 1" : "";
  const [rows] = await pool.query(
    `${PRODUCT_BASE_SELECT} ${whereClause} ORDER BY p.id DESC`,
  );

  return attachVariantsToProducts(rows);
}

/**
 * Lấy danh sách sản phẩm theo category
 */
export async function getProductsByCategory(categoryId) {
  const [rows] = await pool.query(
    `${PRODUCT_BASE_SELECT}
    WHERE p.categoryId = ?
    ORDER BY p.id DESC`,
    [categoryId]
  );

  return attachVariantsToProducts(rows);
}

/**
 * Tìm kiếm sản phẩm theo từ khóa (escape wildcard LIKE và hỗ trợ phân trang)
 */
export async function searchProducts(keyword, page = 1, limit = 50, options = {}) {
  const { activeOnly = false } = options;
  const searchTerm = `%${escapeLikePattern(keyword)}%`;
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;
  const activeFilter = activeOnly ? "p.isActive = 1 AND " : "";

  const [rows] = await pool.query(
    `${PRODUCT_BASE_SELECT}
    WHERE ${activeFilter}(p.name LIKE ? ESCAPE '\\\\' OR p.description LIKE ? ESCAPE '\\\\' OR c.name LIKE ? ESCAPE '\\\\')
    ORDER BY p.id DESC
    LIMIT ? OFFSET ?`,
    [searchTerm, searchTerm, searchTerm, safeLimit, offset],
  );

  return attachVariantsToProducts(rows);
}

/**
 * Lấy chi tiết sản phẩm theo id
 */
export async function getProductById(id) {
  const [rows] = await pool.query(
    `${PRODUCT_BASE_SELECT}
    WHERE p.id = ?`,
    [id]
  );

  if (rows.length === 0) {
    return null;
  }

  await attachVariantsToProducts(rows);
  return rows[0];
}



/**
 * Lấy chi tiết sản phẩm theo id
 */
// export async function getProductById(id) {
//   const [rows] = await pool.query(
//     `SELECT p.*, c.name as categoryName, s.name as supplierName,
//     i.quantity as stockQuantity
//     FROM products p
//     LEFT JOIN categories c ON p.categoryId = c.id
//     LEFT JOIN suppliers s ON p.supplierId = s.id
//     LEFT JOIN inventories i ON p.id = i.productId
//     WHERE p.id = ?`,
//     [id]
//   );
//   return rows[0];
// }

/**
 * Thêm sản phẩm mới
 */
export async function createProduct(data) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // Thêm sản phẩm
    const { sql, values } = buildParameterizedInsert(
      "products",
      data,
      ALLOWED_PRODUCT_COLUMNS,
    );
    const [result] = await connection.query(sql, values);
    const productId = result.insertId;

    // Khởi tạo inventory với số lượng 0
    await connection.query(
      "INSERT INTO inventories (productId, quantity) VALUES (?, 0)",
      [productId]
    );

    await connection.commit();
    return productId;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Cập nhật thông tin sản phẩm
 */
export async function updateProduct(id, data) {
  const update = buildParameterizedUpdate(
    "products",
    "id",
    id,
    data,
    ALLOWED_PRODUCT_COLUMNS,
  );
  if (!update) {
    return false;
  }
  const [result] = await pool.query(update.sql, update.values);
  return result.affectedRows > 0;
}

/**
 * Xoá sản phẩm
 */
export async function deleteProduct(id) {
  const [result] = await pool.query("UPDATE products SET isActive = 0 WHERE id = ?", [id]);
  return result.affectedRows > 0;
}

