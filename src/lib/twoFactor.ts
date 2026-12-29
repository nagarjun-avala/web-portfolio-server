import type { Admin, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import logger from "@/utils/logger";
import { decryptSecret, hashRecoveryCode, matchTotpStep } from "@/utils/totp";

const MAX_WRONG_CODES = 10;
const WINDOW_MS = 15 * 60 * 1000;

/**
 * Wrong authenticator codes per admin, from any IP: six digits could otherwise
 * be guessed by spreading attempts over many addresses. Only reached with the
 * right password or a session, so a stranger can't lock the admin out. In
 * memory, like the other rate limits.
 */
const wrongCodes = new Map<string, { count: number; resetAt: number }>();

function wrongCodeCount(adminId: string): number {
  const entry = wrongCodes.get(adminId);
  if (!entry || entry.resetAt <= Date.now()) return 0;
  return entry.count;
}

function addWrongCode(adminId: string) {
  const count = wrongCodeCount(adminId);
  const resetAt = count
    ? wrongCodes.get(adminId)!.resetAt
    : Date.now() + WINDOW_MS;
  wrongCodes.set(adminId, { count: count + 1, resetAt });
}

/**
 * Update the admin only if it still matches `where`. A raw command because
 * MongoDB applies it in one step, while Prisma's updateMany reads first: two
 * requests with the same code could then both get through.
 */
async function claim(
  adminId: string,
  where: Prisma.InputJsonObject,
  update: Prisma.InputJsonObject,
): Promise<boolean> {
  const result = await db.$runCommandRaw({
    update: "Admin",
    updates: [{ q: { _id: { $oid: adminId }, ...where }, u: update }],
  });
  return result.n === 1;
}

export type SecondStepResult = "ok" | "wrong" | "locked";

export const SECOND_STEP_MESSAGES: Record<
  Exclude<SecondStepResult, "ok">,
  string
> = {
  wrong:
    "That code didn't work. Each code works once, so wait for the next one and try again.",
  locked:
    "Too many wrong codes. Wait 15 minutes, or use one of your recovery codes.",
};

/**
 * Check an authenticator or recovery code, and use it up. Recovery codes are
 * too long to guess, so they keep working when too many wrong codes were sent.
 */
export async function checkSecondStep(
  admin: Pick<Admin, "id" | "twoFactorSecret">,
  input: string,
): Promise<SecondStepResult> {
  const code = input.replace(/\s/g, "");

  if (!/^\d{6}$/.test(code)) {
    const hash = hashRecoveryCode(code);
    const used = await claim(
      admin.id,
      { twoFactorRecoveryCodes: hash },
      { $pull: { twoFactorRecoveryCodes: hash } },
    );
    if (used) logger.warn("A recovery code was used for two-step sign-in");
    return used ? "ok" : "wrong";
  }

  if (wrongCodeCount(admin.id) >= MAX_WRONG_CODES) return "locked";
  // Counted before the check, so parallel guesses can't slip past the limit.
  addWrongCode(admin.id);

  const secret = admin.twoFactorSecret && decryptSecret(admin.twoFactorSecret);
  if (!secret) {
    logger.error(
      "The two-step sign-in key can't be read. Was JWT_SECRET replaced? Sign in with a recovery code and set it up again.",
    );
    return "wrong";
  }
  const step = matchTotpStep(secret, code);
  if (step === null) return "wrong";
  const fresh = await claim(
    admin.id,
    {
      $or: [{ twoFactorLastStep: null }, { twoFactorLastStep: { $lt: step } }],
    },
    { $set: { twoFactorLastStep: step } },
  );
  if (!fresh) return "wrong";
  wrongCodes.delete(admin.id);
  return "ok";
}
