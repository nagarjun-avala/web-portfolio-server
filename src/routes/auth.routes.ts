import express from "express";
import { login, logout, getMe, changePassword } from "../controllers/auth.ctrl";
import { verifyToken } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { loginLimiter, passwordLimiter } from "../middleware/rateLimiter";
import { changePasswordSchema, loginSchema } from "../utils/schemas";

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

export default router;
