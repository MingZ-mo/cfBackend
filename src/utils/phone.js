export const VIETNAM_PHONE_REGEX = /^(0[35789])[0-9]{8}$/;

export const VIETNAM_PHONE_ERROR_MESSAGE =
  "Số điện thoại không hợp lệ (gồm 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09)";

/**
 * Chuẩn hóa số điện thoại bằng cách bỏ khoảng trắng, dấu gạch nối và dấu chấm.
 */
export function normalizePhoneNumber(phone) {
  return String(phone || "")
    .replace(/[\s.-]+/g, "")
    .trim();
}

/**
 * Kiểm tra số điện thoại di động Việt Nam hợp lệ.
 */
export function isValidVietnamPhone(phone) {
  return VIETNAM_PHONE_REGEX.test(normalizePhoneNumber(phone));
}
