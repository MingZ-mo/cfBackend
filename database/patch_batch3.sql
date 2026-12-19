-- ============================================================================
-- Patch SQL Đợt 3 (An toàn khóa ngoại & Idempotent cho MySQL 8 / MariaDB 10.4+)
-- Áp dụng lên DB ecommerce_coffee hiện tại mà KHÔNG cần import lại từ đầu:
--   mysql -u root -p ecommerce_coffee < cfBackend/database/patch_batch3.sql
-- ============================================================================

SET NAMES utf8mb4;
START TRANSACTION;

-- ----------------------------------------------------------------------------
-- [P2-07] Bổ sung Index tìm kiếm & lọc trên bảng products (idempotent)
-- ----------------------------------------------------------------------------
SET @has_idx_products_name := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'products'
    AND INDEX_NAME = 'idx_products_name'
);
SET @sql_idx_products_name := IF(
  @has_idx_products_name = 0,
  'ALTER TABLE `products` ADD INDEX `idx_products_name` (`name`)',
  'SELECT 1'
);
PREPARE stmt_idx_name FROM @sql_idx_products_name;
EXECUTE stmt_idx_name;
DEALLOCATE PREPARE stmt_idx_name;

SET @has_idx_products_active := (
  SELECT COUNT(*)
  FROM INFORMATION_SCHEMA.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'products'
    AND INDEX_NAME = 'idx_products_isActive'
);
SET @sql_idx_products_active := IF(
  @has_idx_products_active = 0,
  'ALTER TABLE `products` ADD INDEX `idx_products_isActive` (`isActive`)',
  'SELECT 1'
);
PREPARE stmt_idx_active FROM @sql_idx_products_active;
EXECUTE stmt_idx_active;
DEALLOCATE PREPARE stmt_idx_active;

-- ----------------------------------------------------------------------------
-- [P3-06] Chuẩn hóa tên & mô tả bảng categories (giữ nguyên id & parentId)
-- ----------------------------------------------------------------------------
UPDATE `categories` SET `name` = 'Robusta', `description` = 'Cà phê Robusta đậm vị, hàm lượng caffeine cao' WHERE `id` = 1;
UPDATE `categories` SET `name` = 'Robusta Lâm Đồng', `description` = 'Hương thơm êm dịu, hậu vị ngọt thanh vùng cao nguyên' WHERE `id` = 3;
UPDATE `categories` SET `name` = 'Robusta Đắk Lắk', `description` = 'Đặc sản cà phê cao nguyên Buôn Ma Thuột đậm đà' WHERE `id` = 4;
UPDATE `categories` SET `name` = 'Robusta Ban Mê', `description` = 'Thủ phủ cà phê Việt Nam, vị đắng cân bằng' WHERE `id` = 5;
UPDATE `categories` SET `name` = 'Arabica', `description` = 'Vị chua thanh nhẹ, hương hoa quả cho buổi sáng' WHERE `id` = 7;
UPDATE `categories` SET `name` = 'Arabica Lâm Đồng', `description` = 'Cà phê Cầu Đất hương thơm tinh tế, vị chua dịu' WHERE `id` = 8;
UPDATE `categories` SET `name` = 'Arabica Gia Lai', `description` = 'Cà phê Arabica vùng đất đỏ bazan hương nồng nàn' WHERE `id` = 9;
UPDATE `categories` SET `name` = 'Culi', `description` = 'Hạt cà phê Culi tuyển chọn, hậu vị đậm sâu kéo dài' WHERE `id` = 10;
UPDATE `categories` SET `name` = 'Cà phê rang xay', `description` = 'Các dòng cà phê bột rang xay thủ công theo gu thưởng thức' WHERE `id` = 11;

-- ----------------------------------------------------------------------------
-- [P3-05] Chuẩn hóa tên & địa chỉ bảng suppliers (giữ nguyên id, code, isActive)
-- ----------------------------------------------------------------------------
UPDATE `suppliers` SET `name` = 'Xưởng Rang Xay Bến Thành Roastery', `address` = 'Quận 1, TP. Hồ Chí Minh', `contactInfo` = '0901234001' WHERE `id` = 1;
UPDATE `suppliers` SET `name` = 'Hợp Tác Xã Cà Phê Buôn Ma Thuột', `address` = 'TP. Buôn Ma Thuột, Đắk Lắk', `contactInfo` = '0901234002' WHERE `id` = 2;
UPDATE `suppliers` SET `name` = 'Nông Trại Cà Phê Ea Kar', `address` = 'Huyện Ea Kar, Đắk Lắk', `contactInfo` = '0901234003' WHERE `id` = 3;
UPDATE `suppliers` SET `name` = 'Nhà Máy Cà Phê Cao Nguyên Cư M\'gar', `address` = 'Huyện Cư M\'gar, Đắk Lắk', `contactInfo` = '0901234004' WHERE `id` = 4;
UPDATE `suppliers` SET `name` = 'HTX Cà Phê Krông Pắc Premium', `address` = 'Huyện Krông Pắc, Đắk Lắk', `contactInfo` = '0901234005' WHERE `id` = 5;
UPDATE `suppliers` SET `name` = 'Xưởng Chế Biến Cà Phê Đắk Mil', `address` = 'Huyện Đắk Mil, Đắk Nông', `contactInfo` = '0901234006' WHERE `id` = 6;
UPDATE `suppliers` SET `name` = 'Nông Trại Cà Phê Cầu Đất Lâm Đồng', `address` = 'Xã Xuân Trường, TP. Đà Lạt, Lâm Đồng', `contactInfo` = '0901234007' WHERE `id` = 7;
UPDATE `suppliers` SET `name` = 'Nông Trại Minh Châu Tây Nguyên', `address` = 'TP. Buôn Ma Thuột, Đắk Lắk', `contactInfo` = '0878254731' WHERE `id` = 8;
UPDATE `suppliers` SET `name` = 'Cơ Sở Cà Phê Gia Lai Truyền Thống', `address` = 'TP. Pleiku, Gia Lai', `contactInfo` = '0901234009' WHERE `id` = 9;
UPDATE `suppliers` SET `name` = 'Nông Trại Sơn La Arabica', `address` = 'TP. Sơn La, Sơn La', `contactInfo` = '0878254732' WHERE `id` = 10;

-- ----------------------------------------------------------------------------
-- [P3-07] Chuẩn hóa biến thể id=1 & bổ sung biến thể đặc thù Cà phê bột
-- Ghi chú: Schema lưu tồn kho theo bảng inventories(productId, quantity), giữ nguyên FK order_items/cart_items.
-- ----------------------------------------------------------------------------
INSERT INTO `variants` (`id`, `name`, `productId`, `additionalPrice`) VALUES
  (1, '500g - Xay pha phin', 1, 140000.00),
  (2, '250g - Nguyên hạt', 1, 0.00),
  (3, '250g - Xay pha phin', 1, 0.00),
  (4, '500g - Xay Espresso', 1, 150000.00),
  (5, '1kg - Nguyên hạt', 1, 420000.00),
  (6, '250g - Nguyên hạt', 2, 0.00),
  (7, '250g - Xay pha phin', 2, 0.00),
  (8, '500g - Xay pha phin', 2, 450000.00),
  (9, '500g - Xay Espresso', 2, 470000.00),
  (10, '250g - Xay pha phin', 4, 0.00),
  (11, '500g - Xay pha phin', 4, 350000.00),
  (12, '1kg - Nguyên hạt', 4, 1100000.00),
  (13, '250g - Xay Pour-over', 5, 0.00),
  (14, '250g - Xay Espresso', 5, 10000.00),
  (15, '500g - Xay Pour-over', 5, 180000.00),
  (16, '250g - Xay Cold Brew (thô)', 6, 0.00),
  (17, '500g - Xay Cold Brew (thô)', 6, 550000.00),
  (18, '1kg - Nguyên hạt', 6, 1650000.00),
  (19, '250g - Xay pha phin', 7, 0.00),
  (20, '500g - Xay pha phin', 7, 460000.00),
  (21, '1kg - Xay pha phin', 7, 1350000.00),
  (22, '250g - Nguyên hạt', 8, 0.00),
  (23, '500g - Xay pha phin', 8, 360000.00),
  (24, '500g - Xay Espresso', 8, 380000.00),
  (25, '250g - Xay Pour-over', 9, 0.00),
  (26, '500g - Xay Pour-over', 9, 350000.00),
  (27, '1kg - Nguyên hạt', 9, 1080000.00),
  (28, '250g - Xay pha phin', 10, 0.00),
  (29, '500g - Xay Espresso', 10, 270000.00),
  (30, '250g - Xay Espresso', 11, 0.00),
  (31, '500g - Xay pha phin', 11, 180000.00),
  (32, '250g - Nguyên hạt', 12, 0.00),
  (33, '500g - Xay pha phin', 12, 900000.00),
  (34, '250g - Xay pha phin', 13, 0.00),
  (35, '500g - Xay Espresso', 13, 370000.00),
  (36, '250g - Xay Espresso', 14, 0.00),
  (37, '500g - Xay pha phin', 14, 720000.00),
  (38, '250g - Xay Pour-over', 15, 0.00),
  (39, '500g - Nguyên hạt', 15, 850000.00),
  (40, '250g - Xay pha phin', 16, 0.00),
  (41, '500g - Xay pha phin', 16, 620000.00),
  (42, '250g - Nguyên hạt', 17, 0.00),
  (43, '500g - Xay Pour-over', 17, 540000.00),
  (44, '250g - Xay Pour-over', 18, 0.00),
  (45, '500g - Xay Espresso', 18, 460000.00)
ON DUPLICATE KEY UPDATE
  `name` = VALUES(`name`),
  `productId` = VALUES(`productId`),
  `additionalPrice` = VALUES(`additionalPrice`);

COMMIT;
