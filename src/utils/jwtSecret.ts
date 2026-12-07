/** JWT signing secret. Startup validation (utils/env.ts) guarantees it is set. */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured");
  return secret;
}
