import nodemailer from "nodemailer";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getMailEnv(smtpKey, mailKey) {
  const smtpValue = process.env[smtpKey]?.trim();
  if (smtpValue) {
    return smtpValue;
  }
  return process.env[mailKey]?.trim() || "";
}

function sanitizeHeaderValue(value) {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim();
}

function getSafeResetUrl(rawUrl) {
  const parsed = new URL(String(rawUrl));
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Liên kết đặt lại mật khẩu không hợp lệ");
  }
  return parsed.toString();
}

function resolveMailConfig() {
  const host = sanitizeHeaderValue(getMailEnv("SMTP_HOST", "MAIL_HOST"));
  const user = sanitizeHeaderValue(getMailEnv("SMTP_USER", "MAIL_USER"));
  // Loại bỏ khoảng trắng ở Gmail App Password (thường hiển thị theo từng cụm 4 ký tự)
  const pass = getMailEnv("SMTP_PASS", "MAIL_PASS").replace(/\s+/g, "");
  const port = Number.parseInt(getMailEnv("SMTP_PORT", "MAIL_PORT") || "587", 10) || 587;
  const rawSecure = getMailEnv("SMTP_SECURE", "MAIL_SECURE");
  const secure = rawSecure === "true" || rawSecure === "1" || port === 465;
  const rawRequireTls = getMailEnv("SMTP_REQUIRE_TLS", "MAIL_REQUIRE_TLS");
  const requireTLS =
    !secure && (port === 587 || rawRequireTls === "true" || rawRequireTls === "1");
  const from = sanitizeHeaderValue(
    getMailEnv("SMTP_FROM", "MAIL_FROM") || (user ? `CoffeeBot <${user}>` : ""),
  );

  return { host, port, secure, requireTLS, user, pass, from };
}

function isSmtpConfigured(config = resolveMailConfig()) {
  return Boolean(config.host && config.user && config.pass);
}

function createTransporter(config = resolveMailConfig()) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: config.requireTLS,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: {
      user: config.user,
      pass: config.pass,
    },
  });
}

/**
 * Gửi email đặt lại mật khẩu qua SMTP/Nodemailer nếu đã cấu hình;
 * nếu chưa cấu hình SMTP ở môi trường local/dev thì log liên kết ở server console để kiểm thử.
 */
export async function sendPasswordResetEmail({ to, name, resetUrl, expiresMinutes = 15 }) {
  if (/[\r\n]/.test(String(to ?? ""))) {
    throw new Error("Địa chỉ email nhận không hợp lệ");
  }

  const safeTo = sanitizeHeaderValue(to);
  const safeResetUrl = getSafeResetUrl(resetUrl);
  const safeName = escapeHtml(name || "bạn");
  const safeUrlHtml = escapeHtml(safeResetUrl);
  const mailConfig = resolveMailConfig();

  if (!isSmtpConfigured(mailConfig)) {
    if (process.env.NODE_ENV !== "production") {
      console.info(
        `[EmailService][Dev] Liên kết đặt lại mật khẩu cho ${safeTo} (hiệu lực ${expiresMinutes} phút): ${safeResetUrl}`,
      );
    } else {
      console.warn(
        "[EmailService] SMTP chưa được cấu hình nên không thể gửi email đặt lại mật khẩu.",
      );
    }
    return { sent: false, mode: "console" };
  }

  const transporter = createTransporter(mailConfig);
  await transporter.sendMail({
    from: mailConfig.from,
    to: safeTo,
    subject: "[CoffeeBot] Đặt lại mật khẩu tài khoản",
    text: `Xin chào ${name || "bạn"},\n\nVui lòng truy cập liên kết sau để đặt lại mật khẩu (hiệu lực ${expiresMinutes} phút):\n${safeResetUrl}\n\nNếu bạn không yêu cầu thay đổi mật khẩu, hãy bỏ qua email này.`,
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1c1410;">
        <h2 style="color: #8b4a24;">Yêu cầu đặt lại mật khẩu</h2>
        <p>Xin chào <b>${safeName}</b>,</p>
        <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản CoffeeBot của bạn. Liên kết có hiệu lực trong <b>${expiresMinutes} phút</b>:</p>
        <p style="margin: 24px 0;">
          <a href="${safeUrlHtml}" style="background:#8b4a24;color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;">
            Đặt lại mật khẩu
          </a>
        </p>
        <p style="font-size: 12px; color: #5c4d43;">Nếu nút trên không hoạt động, hãy sao chép đường dẫn sau vào trình duyệt:<br />${safeUrlHtml}</p>
        <p style="font-size: 12px; color: #5c4d43;">Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.</p>
      </div>
    `,
  });

  return { sent: true, mode: "smtp" };
}
