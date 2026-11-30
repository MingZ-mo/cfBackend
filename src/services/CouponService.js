import CouponModel from "../models/CouponModel.js";

class CouponService {
  // Lấy danh sách mã giảm giá
  static async getAllCoupons(page, limit, options = {}) {
    return await CouponModel.getAllCoupons(page, limit, options);
  }

  // Kiểm tra mã giảm giá hợp lệ
  static async verifyCoupon(code) {
    const coupon = await CouponModel.verifyCoupon(code);
    if (!coupon) {
      const error = new Error(
        "Mã giảm giá không hợp lệ, đã hết hạn hoặc đã hết lượt sử dụng",
      );
      error.statusCode = 400;
      throw error;
    }
    return coupon;
  }

  // Tạo mã giảm giá mới
  static async createCoupon(couponData) {
    const validFrom = new Date(couponData.validFrom);
    const validUntil = new Date(couponData.validUntil);

    if (validFrom > validUntil) {
      const error = new Error("Ngày bắt đầu phải trước ngày kết thúc");
      error.statusCode = 400;
      throw error;
    }

    if (
      Number(couponData.discountPercent) <= 0 ||
      Number(couponData.discountPercent) > 100
    ) {
      const error = new Error("Phần trăm giảm giá phải từ 1 đến 100");
      error.statusCode = 400;
      throw error;
    }

    return await CouponModel.createCoupon({
      ...couponData,
      validFrom,
      validUntil,
    });
  }

  // Cập nhật mã giảm giá
  static async updateCoupon(id, couponData) {
    const payload = { ...couponData };
    if (payload.validFrom !== undefined) {
      payload.validFrom = new Date(payload.validFrom);
    }
    if (payload.validUntil !== undefined) {
      payload.validUntil = new Date(payload.validUntil);
    }

    if (
      payload.validFrom &&
      payload.validUntil &&
      payload.validFrom > payload.validUntil
    ) {
      const error = new Error("Ngày bắt đầu phải trước ngày kết thúc");
      error.statusCode = 400;
      throw error;
    }

    if (
      payload.discountPercent !== undefined &&
      (Number(payload.discountPercent) <= 0 ||
        Number(payload.discountPercent) > 100)
    ) {
      const error = new Error("Phần trăm giảm giá phải từ 1 đến 100");
      error.statusCode = 400;
      throw error;
    }

    return await CouponModel.updateCoupon(id, payload);
  }

  // Xóa mã giảm giá
  static async deleteCoupon(id) {
    await CouponModel.deleteCoupon(id);
    return true;
  }
}

export default CouponService;
