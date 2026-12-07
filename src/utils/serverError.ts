import { Response } from "express";
import logger from "@/utils/logger";

/**
 * Log an unexpected error and send a 500 response.
 * The underlying error message is only exposed outside production.
 */
export function sendServerError(
  res: Response,
  error: unknown,
  context: string,
  publicMessage = "Server Error",
) {
  const message = error instanceof Error ? error.message : String(error);
  logger.error(context, { error: message });
  return res.status(500).json({
    success: false,
    message:
      process.env.NODE_ENV === "production"
        ? publicMessage
        : `${publicMessage}: ${message}`,
  });
}
