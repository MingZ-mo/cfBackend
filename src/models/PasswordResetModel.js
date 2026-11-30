import crypto from "crypto";
import { pool } from "../config/db.js";

export function hashPasswordResetToken(rawToken) {
  return crypto
    .createHash("sha256")
    .update(String(rawToken))
    .digest("hex");
}

/**
 * Tạo token đặt lại mật khẩu dùng 1 lần (lưu SHA-256 hash trong DB, vô hiệu hóa các token cũ chưa dùng).
 */
export async function createPasswordResetToken({
  userId,
  rawToken,
  expiresInMinutes = 15,
}) {
  const safeMinutes = Math.max(1, Number.parseInt(expiresInMinutes, 10) || 15);
  const tokenHash = hashPasswordResetToken(rawToken);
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
    return result.insertId;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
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

    await conn.commit();
    return { userId };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}
