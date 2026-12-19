-- ============================================================================
-- Patch SQL P0 (Idempotent cho MySQL 8 / MariaDB 10.4+)
-- Dành cho database đã import trước đó để đồng bộ cột snapshot, ENUM PAID,
-- độ rộng kiểu dữ liệu tiền/mô tả và collation mà không mất dữ liệu cũ:
--   mysql -u root -p ecommerce_coffee < cfBackend/database/patch_p0.sql
-- ============================================================================

SET NAMES utf8mb4;

-- 1. Mở rộng ENUM trạng thái đơn hàng để hỗ trợ 'PAID'
ALTER TABLE `orders`
  MODIFY COLUMN `status` ENUM('PENDING','PAID','SHIPPING','COMPLETED','CANCELLED') NOT NULL DEFAULT 'PENDING';

-- 2. Bổ sung cột snapshot & address_id cho orders / order_items (idempotent)
SET @has_orders_receiver_name := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'receiverName'
);
SET @sql_orders_receiver_name := IF(
  @has_orders_receiver_name = 0,
  'ALTER TABLE `orders` ADD COLUMN `receiverName` VARCHAR(191) NULL AFTER `shipAddress`',
  'SELECT 1'
);
PREPARE stmt FROM @sql_orders_receiver_name;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_orders_receiver_phone := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'receiverPhone'
);
SET @sql_orders_receiver_phone := IF(
  @has_orders_receiver_phone = 0,
  'ALTER TABLE `orders` ADD COLUMN `receiverPhone` VARCHAR(30) NULL AFTER `receiverName`',
  'SELECT 1'
);
PREPARE stmt FROM @sql_orders_receiver_phone;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_orders_address_id := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = 'address_id'
);
SET @sql_orders_address_id := IF(
  @has_orders_address_id = 0,
  'ALTER TABLE `orders` ADD COLUMN `address_id` INT(11) NULL AFTER `receiverPhone`',
  'SELECT 1'
);
PREPARE stmt FROM @sql_orders_address_id;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_fk_orders_addresses := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND CONSTRAINT_NAME = 'fk_orders_addresses'
);
SET @sql_fk_orders_addresses := IF(
  @has_fk_orders_addresses = 0,
  'ALTER TABLE `orders` ADD KEY `idx_orders_address_id` (`address_id`), ADD CONSTRAINT `fk_orders_addresses` FOREIGN KEY (`address_id`) REFERENCES `addresses` (`id`) ON DELETE SET NULL ON UPDATE CASCADE',
  'SELECT 1'
);
PREPARE stmt FROM @sql_fk_orders_addresses;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_oi_product_name := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'productName'
);
SET @sql_oi_product_name := IF(
  @has_oi_product_name = 0,
  'ALTER TABLE `order_items` ADD COLUMN `productName` VARCHAR(191) NULL AFTER `variantId`',
  'SELECT 1'
);
PREPARE stmt FROM @sql_oi_product_name;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_oi_variant_name := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'variantName'
);
SET @sql_oi_variant_name := IF(
  @has_oi_variant_name = 0,
  'ALTER TABLE `order_items` ADD COLUMN `variantName` VARCHAR(191) NULL AFTER `productName`',
  'SELECT 1'
);
PREPARE stmt FROM @sql_oi_variant_name;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @has_oi_image_url := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'order_items' AND COLUMN_NAME = 'imageUrl'
);
SET @sql_oi_image_url := IF(
  @has_oi_image_url = 0,
  'ALTER TABLE `order_items` ADD COLUMN `imageUrl` VARCHAR(500) NULL AFTER `variantName`',
  'SELECT 1'
);
PREPARE stmt FROM @sql_oi_image_url;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. Nới rộng độ dài mô tả, URL ảnh và độ chính xác tiền tệ
ALTER TABLE `products`
  MODIFY COLUMN `description` TEXT NOT NULL,
  MODIFY COLUMN `imageUrl` VARCHAR(500) DEFAULT NULL;

ALTER TABLE `payments`
  MODIFY COLUMN `amount` DECIMAL(18,2) NOT NULL;

ALTER TABLE `receipts`
  MODIFY COLUMN `amount` DECIMAL(18,2) NOT NULL;

ALTER TABLE `imports`
  MODIFY COLUMN `total_amount` DECIMAL(18,2) DEFAULT 0.00;

-- 4. Đồng nhất collation utf8mb4_unicode_ci cho các bảng cũ dùng general_ci
ALTER TABLE `addresses` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `imports` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `import_details` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `payments` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `payment_bank_transfer_details` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `payment_card_details` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `payment_ewallet_details` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `payment_methods` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `receipts` CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
