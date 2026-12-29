import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { db as prisma } from "@/lib/db";
import { getJwtSecret } from "@/utils/jwtSecret";
import { sendServerError } from "@/utils/serverError";
import { checkSecondStep, SECOND_STEP_MESSAGES } from "@/lib/twoFactor";

const SESSION_MS = 24 * 60 * 60 * 1000; // 1 day

/** Signs a session token and sets it as the httpOnly login cookie. */
export function setSessionCookie(
  res: Response,
  admin: { id: string; email: string },
) {
  const token = jwt.sign({ id: admin.id, email: admin.email }, getJwtSecret(), {
    expiresIn: "1d",
  });
  res.cookie("token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MS,
    sameSite: "lax",
  });
}

export const login = async (req: Request, res: Response) => {
  const { email, password, code } = req.body;

  try {
    const admin = await prisma.admin.findUnique({ where: { email } });
    if (!admin) return res.status(401).json({ message: "Invalid credentials" });

    const isMatch = await bcrypt.compare(password, admin.password);
    if (!isMatch)
      return res.status(401).json({ message: "Invalid credentials" });

    if (admin.twoFactorEnabledAt) {
      // The password was right, so ask for the code. Not an error: it must not
      // use up a sign-in attempt. No cookie is set until the code is checked.
      if (!code?.trim()) return res.json({ twoFactorRequired: true });

      const result = await checkSecondStep(admin, code);
      if (result !== "ok") {
        return res
          .status(result === "locked" ? 429 : 401)
          .json({ message: SECOND_STEP_MESSAGES[result] });
      }
    }

    setSessionCookie(res, admin);

    // The token lives only in the httpOnly cookie, out of reach of page scripts.
    res.json({
      admin: { id: admin.id, name: admin.name, email: admin.email },
    });
  } catch (error) {
    sendServerError(res, error, "Login error");
  }
};

export const logout = (req: Request, res: Response) => {
  res.clearCookie("token", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
  });
  res.json({ message: "Logged out successfully" });
};

export const getMe = async (req: Request, res: Response) => {
  try {
    const admin = await prisma.admin.findUnique({
      where: { id: req.user!.id },
    });
    if (!admin) return res.status(404).json({ message: "Admin not found" });

    // Named fields only, so the password hash and two-step secrets stay here.
    const { id, name, email, createdAt, updatedAt } = admin;
    res.json({ id, name, email, createdAt, updatedAt });
  } catch (_error) {
    res.status(500).json({ message: "Server error" });
  }
};

/**
 * PATCH /api/auth/password
 * Checks the current password, saves the new one, and signs out every other
 * session. This session gets a fresh cookie so it stays signed in.
 */
export const changePassword = async (req: Request, res: Response) => {
  const { currentPassword, newPassword } = req.body;

  try {
    const admin = await prisma.admin.findUnique({
      where: { id: req.user!.id },
    });
    if (!admin) return res.status(404).json({ message: "Admin not found" });

    const isMatch = await bcrypt.compare(currentPassword, admin.password);
    if (!isMatch) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect",
        errors: [
          { field: "body.currentPassword", message: "Incorrect password" },
        ],
      });
    }

    await prisma.admin.update({
      where: { id: admin.id },
      data: {
        password: await bcrypt.hash(newPassword, 12),
        passwordChangedAt: new Date(),
      },
    });

    setSessionCookie(res, admin);
    res.json({ success: true, message: "Password changed" });
  } catch (error) {
    sendServerError(res, error, "Change password error");
  }
};
