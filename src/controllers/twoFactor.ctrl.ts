import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import type { Admin } from "@prisma/client";
import { setSessionCookie } from "@/controllers/auth.ctrl";
import { db } from "@/lib/db";
import { checkSecondStep, SECOND_STEP_MESSAGES } from "@/lib/twoFactor";
import { sendServerError } from "@/utils/serverError";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  matchTotpStep,
  otpauthUrl,
} from "@/utils/totp";

/** Mistakes are 400s, not 401s, so a typo doesn't sign the admin out. */
const reject = (res: Response, field: string, message: string, status = 400) =>
  res.status(status).json({
    success: false,
    message,
    errors: [{ field: `body.${field}`, message }],
  });

/** Loads the signed-in admin and handles errors; replies are never cached. */
const withAdmin =
  (
    context: string,
    handler: (req: Request, res: Response, admin: Admin) => Promise<unknown>,
  ) =>
  async (req: Request, res: Response) => {
    res.set("Cache-Control", "no-store");
    try {
      const admin = await db.admin.findUnique({ where: { id: req.user!.id } });
      if (!admin) return res.status(404).json({ message: "Admin not found" });
      await handler(req, res, admin);
    } catch (error) {
      sendServerError(res, error, context);
    }
  };

/** Checks the password and a code; replies and returns false if either is wrong. */
async function confirmed(req: Request, res: Response, admin: Admin) {
  if (!admin.twoFactorEnabledAt) {
    reject(res, "code", "Two-step sign-in is already off.", 409);
    return false;
  }
  if (!(await bcrypt.compare(req.body.password, admin.password))) {
    reject(res, "password", "Incorrect password");
    return false;
  }
  const result = await checkSecondStep(admin, req.body.code);
  if (result !== "ok") {
    const status = result === "locked" ? 429 : 400;
    reject(res, "code", SECOND_STEP_MESSAGES[result], status);
    return false;
  }
  return true;
}

/** GET /api/auth/2fa */
export const getTwoFactorStatus = withAdmin(
  "Two-step status error",
  async (_req, res, admin) =>
    res.json({
      enabled: !!admin.twoFactorEnabledAt,
      recoveryCodesLeft: admin.twoFactorEnabledAt
        ? admin.twoFactorRecoveryCodes.length
        : 0,
    }),
);

/**
 * POST /api/auth/2fa/setup {password}
 * Makes a key for the authenticator app. Nothing changes at sign-in until
 * /enable confirms that the app has it.
 */
export const startTwoFactorSetup = withAdmin(
  "Two-step setup error",
  async (req, res, admin) => {
    if (admin.twoFactorEnabledAt)
      return reject(res, "password", "Two-step sign-in is already on.", 409);
    if (!(await bcrypt.compare(req.body.password, admin.password)))
      return reject(res, "password", "Incorrect password");

    const secret = generateTotpSecret();
    await db.admin.update({
      where: { id: admin.id },
      data: { twoFactorPendingSecret: encryptSecret(secret) },
    });
    res.json({ secret, otpauthUrl: otpauthUrl(secret, admin.email) });
  },
);

/**
 * POST /api/auth/2fa/enable {code}
 * Turns two-step sign-in on, signs out every other session, and returns the
 * recovery codes. They are only stored as hashes, so this is the one time
 * they can be shown.
 */
export const confirmTwoFactorSetup = withAdmin(
  "Two-step enable error",
  async (req, res, admin) => {
    if (admin.twoFactorEnabledAt)
      return reject(res, "code", "Two-step sign-in is already on.", 409);
    const secret =
      admin.twoFactorPendingSecret &&
      decryptSecret(admin.twoFactorPendingSecret);
    if (!secret)
      return reject(res, "code", "Start the setup again to get a new QR code.");
    const step = matchTotpStep(secret, req.body.code.replace(/\s/g, ""));
    if (step === null)
      return reject(
        res,
        "code",
        "That code didn't match. Check that your phone's clock is set automatically, then try the next code.",
      );

    const recoveryCodes = generateRecoveryCodes();
    await db.admin.update({
      where: { id: admin.id },
      data: {
        twoFactorEnabledAt: new Date(),
        twoFactorSecret: admin.twoFactorPendingSecret,
        twoFactorPendingSecret: null,
        twoFactorLastStep: step,
        twoFactorRecoveryCodes: recoveryCodes.map(hashRecoveryCode),
      },
    });
    setSessionCookie(res, admin);
    res.json({ success: true, recoveryCodes });
  },
);

/** POST /api/auth/2fa/disable {password, code} */
export const disableTwoFactor = withAdmin(
  "Two-step disable error",
  async (req, res, admin) => {
    if (!(await confirmed(req, res, admin))) return;
    await db.admin.update({
      where: { id: admin.id },
      data: {
        twoFactorEnabledAt: null,
        twoFactorSecret: null,
        twoFactorPendingSecret: null,
        twoFactorLastStep: null,
        twoFactorRecoveryCodes: [],
      },
    });
    res.json({ success: true, message: "Two-step sign-in is off" });
  },
);

/** POST /api/auth/2fa/recovery-codes {password, code}: replaces the old ones. */
export const regenerateRecoveryCodes = withAdmin(
  "Recovery codes error",
  async (req, res, admin) => {
    if (!(await confirmed(req, res, admin))) return;
    const recoveryCodes = generateRecoveryCodes();
    await db.admin.update({
      where: { id: admin.id },
      data: { twoFactorRecoveryCodes: recoveryCodes.map(hashRecoveryCode) },
    });
    res.json({ success: true, recoveryCodes });
  },
);
