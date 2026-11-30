import CouponService from "../services/CouponService.js";

class CouponController {
  // Lấy danh sách mã giảm giá (Admin/Sale xem tất cả để quản trị; khách hàng chỉ thấy mã hợp lệ)
  static async getAllCoupons(req, res, next) {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
      const isAdminOrSale = ["ADMIN", "SALE"].includes(req.user?.role?.code);

      const coupons = await CouponService.getAllCoupons(page, limit, {
        includeAll: isAdminOrSale,
      });
      const total = coupons[0]?.total_count || 0;
      const responseCoupons = isAdminOrSale
        ? coupons
        : coupons.map(({ id, code, discountPercent, validUntil }) => ({
            id,
            code,
            discountPercent,
            validUntil,
          }));

      res.json({
        success: true,
        data: {
          coupons: responseCoupons,
          pagination: {
            page,
            limit,
            total,
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }

  // Kiểm tra mã giảm giá hợp lệ
  static async verifyCoupon(req, res, next) {
    try {
      const { code } = req.body;
      const coupon = await CouponService.verifyCoupon(code);
      res.json({
        success: true,
        message: "Mã giảm giá hợp lệ",
        data: {
          couponId: coupon.id,
          code: coupon.code,
          discountPercent: coupon.discountPercent,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  // Tạo mã giảm giá mới
  static async createCoupon(req, res, next) {
    try {
      const coupon = await CouponService.createCoupon(req.body);
      res.status(201).json({
        success: true,
        message: "Tạo mã giảm giá mới thành công",
        data: coupon,
      });
    } catch (error) {
      next(error);
    }
  }

  // Cập nhật mã giảm giá
  static async updateCoupon(req, res, next) {
    try {
      const { id } = req.params;
      const coupon = await CouponService.updateCoupon(id, req.body);
      res.json({
        success: true,
        message: "Cập nhật mã giảm giá thành công",
        data: coupon,
      });
    } catch (error) {
      next(error);
    }
  }

  // Xóa mã giảm giá
  static async deleteCoupon(req, res, next) {
    try {
      const { id } = req.params;
      await CouponService.deleteCoupon(id);
      res.json({
        success: true,
        message: "Xóa mã giảm giá thành công",
      });
    } catch (error) {
      next(error);
    }
  }
}

export default CouponController;
