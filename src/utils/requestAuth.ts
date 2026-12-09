import { Request } from "express";
import jwt from "jsonwebtoken";
import { getJwtSecret } from "@/utils/jwtSecret";

/** The login token sent with a request, from the cookie or a Bearer header. */
export function getRequestToken(req: Request): string | undefined {
  return req.cookies?.token || req.headers["authorization"]?.split(" ")[1];
}

/**
 * True if the request carries a valid admin token. Unlike verifyToken this
 * never rejects: public routes use it to decide whether to include drafts.
 */
export function isAdminRequest(req: Request): boolean {
  const token = getRequestToken(req);
  if (!token) return false;
  try {
    jwt.verify(token, getJwtSecret());
    return true;
  } catch {
    return false;
  }
}
