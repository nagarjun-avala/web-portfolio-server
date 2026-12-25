import express from "express";
import { login, logout, getMe, changePassword } from "../controllers/auth.ctrl";
import { verifyToken } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { passwordLimiter, strictLimiter } from "../middleware/rateLimiter";
import { changePasswordSchema, loginSchema } from "../utils/schemas";

const router = express.Router();

router.post("/login", strictLimiter, validate(loginSchema), login);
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
