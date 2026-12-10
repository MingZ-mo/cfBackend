const loginFailures = new Map();
const genericBuckets = new Map();

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 5;

function getClientIp(req) {
  return (
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.ip ||
    req.connection?.remoteAddress ||
    "unknown"
  );
}

function getLoginKey(req, identifier) {
  return `${getClientIp(req)}:${String(identifier || "").trim().toLowerCase()}`;
}

/**
 * Middleware chặn brute-force đăng nhập khi sai quá số lần cho phép trong 15 phút.
 */
export function checkLoginRateLimit(req, res, next) {
  const key = getLoginKey(req, req.body?.email);
  const now = Date.now();
  const entry = loginFailures.get(key);

  if (entry && entry.resetAt > now && entry.count >= MAX_LOGIN_ATTEMPTS) {
    const retryAfterSeconds = Math.ceil((entry.resetAt - now) / 1000);
    res.setHeader("Retry-After", String(retryAfterSeconds));
    return res.status(429).json({
      success: false,
      error: "Quá nhiều lần đăng nhập thất bại",
      message: `Bạn đã nhập sai quá ${MAX_LOGIN_ATTEMPTS} lần. Vui lòng thử lại sau ${Math.ceil(retryAfterSeconds / 60)} phút.`,
    });
  }

  if (entry && entry.resetAt <= now) {
    loginFailures.delete(key);
  }

  next();
}

export function recordLoginFailure(req, identifier) {
  const key = getLoginKey(req, identifier);
  const now = Date.now();
  const entry = loginFailures.get(key);

  if (!entry || entry.resetAt <= now) {
    loginFailures.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return;
  }

  entry.count += 1;
}

export function resetLoginFailures(req, identifier) {
  loginFailures.delete(getLoginKey(req, identifier));
}

/**
 * Rate limiter chung cho các endpoint nhạy cảm (quên mật khẩu, đặt lại mật khẩu, v.v.).
 * Mặc định phân tách theo IP; hỗ trợ keyGenerator(req, clientIp) để giới hạn theo từng tài khoản/token.
 */
export function createIpRateLimiter({
  windowMs = 15 * 60 * 1000,
  maxRequests = 10,
  prefix = "rl",
  message = "Quá nhiều yêu cầu, vui lòng thử lại sau ít phút",
  keyGenerator = null,
} = {}) {
  return (req, res, next) => {
    const clientIp = getClientIp(req);
    const bucketId =
      typeof keyGenerator === "function"
        ? keyGenerator(req, clientIp)
        : clientIp;
    const key = `${prefix}:${bucketId}`;
    const now = Date.now();
    const entry = genericBuckets.get(key);

    if (!entry || entry.resetAt <= now) {
      genericBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= maxRequests) {
      const retryAfterSeconds = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        success: false,
        error: "Too Many Requests",
        message,
      });
    }

    entry.count += 1;
    next();
  };
}
