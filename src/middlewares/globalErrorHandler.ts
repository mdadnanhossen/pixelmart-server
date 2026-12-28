import { NextFunction, Request, Response } from "express";

/**
 * Centralized error handler.
 *
 * - Logs the FULL error (message + stack) on the server, together with the
 *   request method/URL, so nothing is ever lost for debugging.
 * - Never echoes internal details for server errors: 5xx responses always
 *   return the same generic message.
 * - 4xx responses keep their (developer-written, user-facing) message so the
 *   existing API contract and frontend error handling stay unchanged.
 * - Request bodies/headers are never logged (they can contain passwords,
 *   cookies or file data) and no secrets are sent to the client.
 */
const globalErrorHandler = (
  err: any,
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  // Full error stays on the server only.
  console.error(
    `[ERROR] ${new Date().toISOString()} ${req.method} ${req.originalUrl}`,
    err?.stack || err?.message || err
  );

  // If headers were already sent (streaming/download failures), delegate to
  // Express so the connection is torn down instead of appending JSON.
  if (res.headersSent) {
    next(err);
    return;
  }

  const statusCode =
    typeof err?.statusCode === "number" &&
    err.statusCode >= 400 &&
    err.statusCode < 600
      ? err.statusCode
      : 500;

  // Only expected, user-facing 4xx messages are echoed back. Anything that
  // reaches 500 (or carries no usable status) is masked.
  const message =
    statusCode < 500
      ? err?.message || "Bad request."
      : "Internal Server Error.";

  res.status(statusCode).json({
    success: false,
    message,
  });
};

export default globalErrorHandler;
