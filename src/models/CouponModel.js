import { pool } from "../config/db.js";

function normalizeUsageLimit(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

class CouponModel {
  // Lấy danh sách mã giảm giá (Admin/Sale thấy tất cả; khách hàng chỉ thấy mã hợp lệ)
  static async getAllCoupons(page = 1, limit = 10, { includeAll = false } = {}) {
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 10));
    const safePage = Math.max(1, Number(page) || 1);
    const offset = (safePage - 1) * safeLimit;

    const whereClause = includeAll
      ? ""
      : `WHERE isActive = 1
           AND validFrom <= NOW()
           AND validUntil >= NOW()
           AND (usageLimit IS NULL OR usageLimit <= 0 OR usedCount < usageLimit)`;

    const orderClause = includeAll ? "ORDER BY id DESC" : "ORDER BY validUntil DESC";

    const [coupons] = await pool.query(
      `SELECT *,
              COUNT(*) OVER() as total_count
       FROM coupons
       ${whereClause}
       ${orderClause}
       LIMIT ? OFFSET ?`,
      [safeLimit, offset],
    );
    return coupons;
  }

  // Lấy chi tiết mã giảm giá
  static async getCouponById(id) {
    const [coupon] = await pool.query("SELECT * FROM coupons WHERE id = ?", [
      id,
    ]);
    return coupon[0];
  }

  // Kiểm tra mã giảm giá tồn tại
  static async checkCodeExists(code, excludeId = null) {
    const normalizedCode = String(code || "").trim().toUpperCase();
    const [result] = await pool.query(
      "SELECT id FROM coupons WHERE code = ? AND id != COALESCE(?, -1)",
      [normalizedCode, excludeId],
    );
    return result.length > 0;
  }

  // Kiểm tra mã giảm giá hợp lệ (kể cả trạng thái, thời hạn và usageLimit)
  static async verifyCoupon(code) {
    const [coupon] = await pool.query(
      `SELECT * FROM coupons
       WHERE code = ?
         AND isActive = 1
         AND validFrom <= NOW()
         AND validUntil >= NOW()
         AND (usageLimit IS NULL OR usageLimit <= 0 OR usedCount < usageLimit)`,
      [String(code || "").trim().toUpperCase()],
    );
    return coupon[0];
  }

  // Tạo mã giảm giá mới
  static async createCoupon(couponData) {
    const code = String(couponData.code || "").trim().toUpperCase();
    const { discountPercent, validFrom, validUntil } = couponData;
    const isActive =
      couponData.isActive === undefined ? 1 : couponData.isActive ? 1 : 0;
    const usageLimit = normalizeUsageLimit(couponData.usageLimit);

    // Kiểm tra code đã tồn tại
    const codeExists = await this.checkCodeExists(code);
    if (codeExists) {
      throw new Error("Mã giảm giá đã tồn tại");
    }

    const [result] = await pool.query(
      `INSERT INTO coupons (code, discountPercent, validFrom, validUntil, isActive, usageLimit, usedCount)
       VALUES (?, ?, ?, ?, ?, ?, 0)`,
      [code, discountPercent, validFrom, validUntil, isActive, usageLimit],
    );

    return this.getCouponById(result.insertId);
  }

  // Cập nhật mã giảm giá
  static async updateCoupon(id, couponData) {
    // Kiểm tra coupon có tồn tại không
    const existingCoupon = await this.getCouponById(id);
    if (!existingCoupon) {
      throw new Error("Không tìm thấy mã giảm giá");
    }

    const normalizedCode =
      couponData.code !== undefined
        ? String(couponData.code || "").trim().toUpperCase()
        : undefined;

    // Kiểm tra code đã tồn tại (nếu có truyền code mới)
    if (normalizedCode && normalizedCode !== existingCoupon.code) {
      const codeExists = await this.checkCodeExists(normalizedCode, id);
      if (codeExists) {
        throw new Error("Mã giảm giá đã tồn tại");
      }
    }

    // Tạo câu query động chỉ cập nhật các trường được truyền lên
    const updates = [];
    const values = [];

    if (normalizedCode !== undefined) {
      updates.push("code = ?");
      values.push(normalizedCode);
    }

    if (couponData.discountPercent !== undefined) {
      updates.push("discountPercent = ?");
      values.push(couponData.discountPercent);
    }

    if (couponData.validFrom !== undefined) {
      updates.push("validFrom = ?");
      values.push(couponData.validFrom);
    }

    if (couponData.validUntil !== undefined) {
      updates.push("validUntil = ?");
      values.push(couponData.validUntil);
    }

    if (couponData.usageLimit !== undefined) {
      updates.push("usageLimit = ?");
      values.push(normalizeUsageLimit(couponData.usageLimit));
    }

    if (couponData.isActive !== undefined) {
      updates.push("isActive = ?");
      values.push(couponData.isActive ? 1 : 0);
    }

    // Nếu không có trường nào để cập nhật
    if (updates.length === 0) {
      return existingCoupon;
    }

    values.push(id);

    await pool.query(
      `UPDATE coupons SET ${updates.join(", ")} WHERE id = ?`,
      values,
    );

    return this.getCouponById(id);
  }

  // Xóa mã giảm giá
  static async deleteCoupon(id) {
    // Kiểm tra mã giảm giá có đang được sử dụng trong đơn hàng không
    const [orders] = await pool.query(
      "SELECT COUNT(*) as count FROM orders WHERE couponId = ?",
      [id]
    );

    if (orders[0].count > 0) {
      throw new Error(
        "Không thể xóa mã giảm giá đang được sử dụng trong đơn hàng"
      );
    }

    const [result] = await pool.query("DELETE FROM coupons WHERE id = ?", [id]);

    if (result.affectedRows === 0) {
      throw new Error("Không tìm thấy mã giảm giá");
    }

    return true;
  }
}

export default CouponModel;
