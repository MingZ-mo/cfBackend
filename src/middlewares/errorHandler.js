export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const isInternalRuntimeOrSqlError =
    Boolean(err?.sqlState) ||
    Boolean(err?.sql) ||
    (typeof err?.code === "string" &&
      (err.code.startsWith("ER_") ||
        err.code === "ECONNREFUSED" ||
        err.code === "PROTOCOL_CONNECTION_LOST")) ||
    err instanceof AggregateError ||
    err instanceof TypeError ||
    err instanceof ReferenceError ||
    err instanceof SyntaxError;

  let statusCode = Number(err?.statusCode) || 0;
  if (!statusCode) {
    if (isInternalRuntimeOrSqlError) {
      statusCode = 500;
    } else if (/không tìm thấy/i.test(err?.message || "")) {
      statusCode = 404;
    } else if (/không có quyền/i.test(err?.message || "")) {
      statusCode = 403;
    } else if (err?.message) {
      statusCode = 400;
    } else {
      statusCode = 500;
    }
  }

  if (statusCode >= 500) {
    console.error("[ServerError]", err);
  }

  const clientMessage =
    statusCode >= 500
      ? "Lỗi hệ thống, vui lòng thử lại sau"
      : err?.message || "Yêu cầu không hợp lệ";

  res.status(statusCode).json({
    success: false,
    error: clientMessage,
    message: clientMessage,
  });
}
