import crypto from "crypto";
import { pool } from "../config/db.js";

const MAX_OTP_VERIFY_ATTEMPTS = 5;
const otpFailureCounts = new Map();

function getOtpHmacSecret() {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new Error("Thiếu JWT_SECRET để xử lý mã OTP đặt lại mật khẩu");
  }
  return secret;
}

export function hashPasswordResetToken(rawToken) {
  return crypto
    .createHash("sha256")
    .update(String(rawToken))
    .digest("hex");
}

export function hashPasswordResetOtp(userId, rawOtp) {
  return crypto
    .createHmac("sha256", getOtpHmacSecret())
    .update(`otp:${userId}:${String(rawOtp).trim()}`)
    .digest("hex");
}

async function storePasswordResetHash({ userId, tokenHash, expiresInMinutes = 15 }) {
  const safeMinutes = Math.max(1, Number.parseInt(expiresInMinutes, 10) || 15);
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    await conn.query(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE user_id = ? AND used_at IS NULL`,
      [userId],
    );

    const [result] = await conn.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
      [userId, tokenHash, safeMinutes],
    );

    await conn.commit();
    otpFailureCounts.delete(userId);
    return result.insertId;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/**
 * Tạo token đặt lại mật khẩu dùng 1 lần (lưu SHA-256 hash trong DB, vô hiệu hóa các token cũ chưa dùng).
 */
export async function createPasswordResetToken({
  userId,
  rawToken,
  expiresInMinutes = 15,
}) {
  return storePasswordResetHash({
    userId,
    tokenHash: hashPasswordResetToken(rawToken),
    expiresInMinutes,
  });
}

/**
 * Tạo mã OTP 6 chữ số dùng 1 lần (lưu HMAC-SHA256 theo userId trong DB, vô hiệu hóa mã cũ chưa dùng).
 */
export async function createPasswordResetOtp({
  userId,
  otp,
  expiresInMinutes = 15,
}) {
  return storePasswordResetHash({
    userId,
    tokenHash: hashPasswordResetOtp(userId, otp),
    expiresInMinutes,
  });
}

async function applyPasswordResetForUser(conn, { userId, hashedPassword }) {
  const [userUpdate] = await conn.query(
    `UPDATE users
     SET password = ?
     WHERE id = ? AND isActive = 1 AND deletedAt IS NULL`,
    [hashedPassword, userId],
  );

  if (userUpdate.affectedRows === 0) {
    const error = new Error(
      "Tài khoản không tồn tại hoặc đã bị vô hiệu hóa",
    );
    error.statusCode = 400;
    throw error;
  }

  await conn.query(
    `UPDATE password_reset_tokens
     SET used_at = NOW()
     WHERE user_id = ? AND used_at IS NULL`,
    [userId],
  );

  await conn.query(
    `UPDATE sessions
     SET revoked_at = NOW(), revoke_reason = 'Password reset'
     WHERE user_id = ? AND revoked_at IS NULL`,
    [userId],
  );

  otpFailureCounts.delete(userId);
}

/**
 * Kiểm tra token dùng 1 lần, cập nhật mật khẩu mới và thu hồi toàn bộ phiên đăng nhập hiện có.
 */
export async function consumeResetTokenAndChangePassword({
  rawToken,
  hashedPassword,
}) {
  const tokenHash = hashPasswordResetToken(rawToken);
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT id, user_id,
              (used_at IS NULL AND expires_at > NOW()) AS is_valid
       FROM password_reset_tokens
       WHERE token_hash = ?
       LIMIT 1
       FOR UPDATE`,
      [tokenHash],
    );

    if (rows.length === 0 || !rows[0].is_valid) {
      const error = new Error(
        "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn",
      );
      error.statusCode = 400;
      throw error;
    }

    const { user_id: userId } = rows[0];
    await applyPasswordResetForUser(conn, { userId, hashedPassword });

    await conn.commit();
    return { userId };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/**
 * Xác thực mã OTP 6 chữ số (tối đa 5 lần đoán sai cho mỗi mã), đổi mật khẩu và thu hồi phiên cũ.
 */
export async function consumeOtpAndChangePassword({
  userId,
  otp,
  hashedPassword,
}) {
  const otpHash = hashPasswordResetOtp(userId, otp);
  const conn = await pool.getConnection();
  let committed = false;

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT id,
              (used_at IS NULL AND expires_at > NOW()) AS is_valid
       FROM password_reset_tokens
       WHERE user_id = ? AND token_hash = ?
       LIMIT 1
       FOR UPDATE`,
      [userId, otpHash],
    );

    if (rows.length === 0 || !rows[0].is_valid) {
      const [activeRows] = await conn.query(
        `SELECT id
         FROM password_reset_tokens
         WHERE user_id = ? AND used_at IS NULL AND expires_at > NOW()
         LIMIT 1
         FOR UPDATE`,
        [userId],
      );

      if (activeRows.length > 0) {
        const failures = (otpFailureCounts.get(userId) || 0) + 1;
        if (failures >= MAX_OTP_VERIFY_ATTEMPTS) {
          await conn.query(
            `UPDATE password_reset_tokens
             SET used_at = NOW()
             WHERE user_id = ? AND used_at IS NULL`,
            [userId],
          );
          await conn.commit();
          committed = true;
          otpFailureCounts.delete(userId);
        } else {
          otpFailureCounts.set(userId, failures);
        }
      } else {
        otpFailureCounts.delete(userId);
      }

      const error = new Error(
        "Mã OTP không hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại hoặc yêu cầu mã mới.",
      );
      error.statusCode = 400;
      throw error;
    }

    await applyPasswordResetForUser(conn, { userId, hashedPassword });

    await conn.commit();
    committed = true;
    return { userId };
  } catch (error) {
    if (!committed) {
      await conn.rollback();
    }
    throw error;
  } finally {
    conn.release();
  }
}
