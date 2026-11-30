import nodemailer from "nodemailer";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSmtpConfigured() {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim(),
  );
}

function createTransporter() {
  const port = Number.parseInt(process.env.SMTP_PORT || "587", 10) || 587;
  const secure =
    process.env.SMTP_SECURE === "true" ||
    process.env.SMTP_SECURE === "1" ||
    port === 465;

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST.trim(),
    port,
    secure,
    auth: {
      user: process.env.SMTP_USER.trim(),
      pass: process.env.SMTP_PASS.trim(),
    },
  });
}

/**
 * Gửi email đặt lại mật khẩu qua SMTP/Nodemailer nếu đã cấu hình;
 * nếu chưa cấu hình SMTP ở môi trường local/dev thì log liên kết ở server console để kiểm thử.
 */
export async function sendPasswordResetEmail({ to, name, resetUrl, expiresMinutes = 15 }) {
  const safeName = escapeHtml(name || "bạn");
  const safeUrl = escapeHtml(resetUrl);

  if (!isSmtpConfigured()) {
    if (process.env.NODE_ENV !== "production") {
      console.info(
        `[EmailService][Dev] Liên kết đặt lại mật khẩu cho ${to} (hiệu lực ${expiresMinutes} phút): ${resetUrl}`,
      );
    } else {
      console.warn(
        "[EmailService] SMTP chưa được cấu hình nên không thể gửi email đặt lại mật khẩu.",
      );
    }
    return { sent: false, mode: "console" };
  }

  const from =
    process.env.SMTP_FROM?.trim() ||
    `CoffeeBot <${process.env.SMTP_USER.trim()}>`;

  const transporter = createTransporter();
  await transporter.sendMail({
    from,
    to,
    subject: "[CoffeeBot] Đặt lại mật khẩu tài khoản",
    text: `Xin chào ${name || "bạn"},\n\nVui lòng truy cập liên kết sau để đặt lại mật khẩu (hiệu lực ${expiresMinutes} phút):\n${resetUrl}\n\nNếu bạn không yêu cầu thay đổi mật khẩu, hãy bỏ qua email này.`,
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1c1410;">
        <h2 style="color: #8b4a24;">Yêu cầu đặt lại mật khẩu</h2>
        <p>Xin chào <b>${safeName}</b>,</p>
        <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản CoffeeBot của bạn. Liên kết có hiệu lực trong <b>${expiresMinutes} phút</b>:</p>
        <p style="margin: 24px 0;">
          <a href="${safeUrl}" style="background:#8b4a24;color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;">
            Đặt lại mật khẩu
          </a>
        </p>
        <p style="font-size: 12px; color: #5c4d43;">Nếu nút trên không hoạt động, hãy sao chép đường dẫn sau vào trình duyệt:<br />${safeUrl}</p>
        <p style="font-size: 12px; color: #5c4d43;">Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.</p>
      </div>
    `,
  });

  return { sent: true, mode: "smtp" };
}
