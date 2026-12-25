import { Request } from "express";
import jwt from "jsonwebtoken";
import { db } from "@/lib/db";
import { getJwtSecret } from "@/utils/jwtSecret";

export type AdminTokenPayload = {
  id: string;
  iat?: number;
  [key: string]: unknown;
};

/** The login token sent with a request, from the cookie or a Bearer header. */
export function getRequestToken(req: Request): string | undefined {
  return req.cookies?.token || req.headers["authorization"]?.split(" ")[1];
}

/**
 * The admin a token belongs to, or null if the token is invalid, expired,
 * belongs to a deleted admin, or was issued before the password last changed.
 */
export async function verifyAdminToken(
  token: string | undefined,
): Promise<AdminTokenPayload | null> {
  if (!token) return null;
  let payload: AdminTokenPayload;
  try {
    payload = jwt.verify(token, getJwtSecret()) as AdminTokenPayload;
  } catch {
    return null;
  }
  const admin = await db.admin.findUnique({
    where: { id: payload.id },
    select: { passwordChangedAt: true },
  });
  if (!admin) return null;
  if (admin.passwordChangedAt && payload.iat !== undefined) {
    // iat is in whole seconds; a token from the same second as the change
    // (the one issued by the change itself) is still accepted.
    const changedAt = Math.floor(admin.passwordChangedAt.getTime() / 1000);
    if (payload.iat < changedAt) return null;
  }
  return payload;
}

/**
 * True if the request carries a token that is signed and unexpired. Cheap (no
 * database): only used to keep admin requests out of the shared cache.
 */
export function hasSignedAdminToken(req: Request): boolean {
  const token = getRequestToken(req);
  if (!token) return false;
  try {
    jwt.verify(token, getJwtSecret());
    return true;
  } catch {
    return false;
  }
}

/**
 * True if the request comes from a signed-in admin. Unlike verifyToken this
 * never rejects: public routes use it to decide whether to include drafts.
 */
export async function isAdminRequest(req: Request): Promise<boolean> {
  try {
    return (await verifyAdminToken(getRequestToken(req))) !== null;
  } catch {
    return false;
  }
}
