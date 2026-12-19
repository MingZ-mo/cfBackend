-- ============================================================================
-- Patch SQL P1 (Idempotent cho MySQL 8 / MariaDB 10.4+)
-- Bổ sung:
--   1. Cột usageLimit & usedCount cho bảng coupons + gia hạn seed coupon demo
--   2. Bảng password_reset_tokens cho luồng Quên mật khẩu qua email token
-- Chạy: mysql -u root -p ecommerce_coffee < cfBackend/database/patch_p1.sql
-- ============================================================================

SET NAMES utf8mb4;

-- 1. Thêm usageLimit & usedCount vào bảng coupons (idempotent)
SET @has_coupon_usage_limit := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'coupons' AND COLUMN_NAME = 'usageLimit'
);
SET @sql_coupon_usage_limit := IF(
  @has_coupon_usage_limit = 0,
  'ALTER TABLE `coupons` ADD COLUMN `usageLimit` INT(11) NULL AFTER `isActive`',
  'SELECT 1'
);
PREPARE stmt FROM @sql_coupon_usage_limit;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_coupon_used_count := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'coupons' AND COLUMN_NAME = 'usedCount'
);
SET @sql_coupon_used_count := IF(
  @has_coupon_used_count = 0,
  'ALTER TABLE `coupons` ADD COLUMN `usedCount` INT(11) NOT NULL DEFAULT 0 AFTER `usageLimit`',
  'SELECT 1'
);
PREPARE stmt FROM @sql_coupon_used_count;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Đồng bộ lại usedCount theo đơn hàng thực tế (bỏ qua đơn CANCELLED) nếu cột mới được thêm
UPDATE `coupons` c
SET c.`usedCount` = (
  SELECT COUNT(*)
  FROM `orders` o
  WHERE o.`couponId` = c.`id` AND o.`status` <> 'CANCELLED'
)
WHERE @has_coupon_used_count = 0;

-- Làm mới hạn dùng cho bộ seed coupon mẫu nếu đã hết hạn
UPDATE `coupons`
SET `validFrom` = '2026-01-01 00:00:00.000',
    `validUntil` = '2027-12-31 23:59:59.000'
WHERE `code` IN ('SUMMER25', 'VACATION26', 'KID')
  AND `validUntil` < NOW();

-- 2. Tạo bảng password_reset_tokens cho chức năng Quên mật khẩu
CREATE TABLE IF NOT EXISTS `password_reset_tokens` (
  `id` INT(11) NOT NULL AUTO_INCREMENT,
  `user_id` INT(11) NOT NULL,
  `token_hash` VARCHAR(64) NOT NULL,
  `expires_at` DATETIME NOT NULL,
  `used_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_password_reset_token_hash` (`token_hash`),
  KEY `idx_prt_user_id` (`user_id`),
  KEY `idx_prt_expires_at` (`expires_at`),
  CONSTRAINT `fk_prt_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
