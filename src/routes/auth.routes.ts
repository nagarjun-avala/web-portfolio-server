import express from "express";
import { login, logout, getMe, changePassword } from "../controllers/auth.ctrl";
import {
  confirmTwoFactorSetup,
  disableTwoFactor,
  getTwoFactorStatus,
  regenerateRecoveryCodes,
  startTwoFactorSetup,
} from "../controllers/twoFactor.ctrl";
import { verifyToken } from "../middleware/auth";
import { validate } from "../middleware/validate";
import {
  loginLimiter,
  passwordLimiter,
  twoFactorLimiter,
} from "../middleware/rateLimiter";
import {
  changePasswordSchema,
  loginSchema,
  twoFactorConfirmSchema,
  twoFactorEnableSchema,
  twoFactorSetupSchema,
} from "../utils/schemas";

const router = express.Router();

router.post("/login", loginLimiter, validate(loginSchema), login);
router.post("/logout", logout);
router.get("/me", verifyToken, getMe);
router.patch(
  "/password",
  passwordLimiter,
  verifyToken,
  validate(changePasswordSchema),
  changePassword,
);

// Two-step sign-in
router.get("/2fa", verifyToken, getTwoFactorStatus);
router.post(
  "/2fa/setup",
  twoFactorLimiter,
  verifyToken,
  validate(twoFactorSetupSchema),
  startTwoFactorSetup,
);
router.post(
  "/2fa/enable",
  twoFactorLimiter,
  verifyToken,
  validate(twoFactorEnableSchema),
  confirmTwoFactorSetup,
);
router.post(
  "/2fa/disable",
  twoFactorLimiter,
  verifyToken,
  validate(twoFactorConfirmSchema),
  disableTwoFactor,
);
router.post(
  "/2fa/recovery-codes",
  twoFactorLimiter,
  verifyToken,
  validate(twoFactorConfirmSchema),
  regenerateRecoveryCodes,
);

export default router;
