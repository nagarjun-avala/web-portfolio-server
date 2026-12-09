import { Response } from "express";
import { Prisma } from "@prisma/client";
import logger from "@/utils/logger";

/**
 * Turn a known database error into a status and a message the admin can act
 * on, e.g. a duplicate slug. Returns null for anything else.
 */
function describePrismaError(
  error: unknown,
): { status: number; message: string } | null {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      const target = error.meta?.target;
      const fields = Array.isArray(target)
        ? target.join(", ")
        : typeof target === "string"
          ? target.replace(/^\w+_(\w+)_key$/, "$1")
          : "value";
      return {
        status: 409,
        message: `Another item already uses this ${fields}. Choose a different one.`,
      };
    }
    if (error.code === "P2025" || error.code === "P2023") {
      return { status: 404, message: "Item not found." };
    }
  }
  if (error instanceof Prisma.PrismaClientValidationError) {
    // The last line names the bad field, e.g. "Unknown argument `foo`."
    const detail = error.message.trim().split("\n").pop()?.trim();
    return {
      status: 400,
      message: `Invalid data${detail ? `: ${detail}` : "."}`,
    };
  }
  return null;
}

/**
 * Log an unexpected error and send an error response. Known database errors
 * get a 4xx with a clear message; anything else is a 500 whose details are
 * only exposed outside production.
 */
export function sendServerError(
  res: Response,
  error: unknown,
  context: string,
  publicMessage = "Server Error",
) {
  const message = error instanceof Error ? error.message : String(error);
  const known = describePrismaError(error);
  if (known) {
    logger.warn(context, { error: message, status: known.status });
    return res
      .status(known.status)
      .json({ success: false, message: known.message });
  }

  logger.error(context, { error: message });
  return res.status(500).json({
    success: false,
    message:
      process.env.NODE_ENV === "production"
        ? publicMessage
        : `${publicMessage}: ${message}`,
  });
}
