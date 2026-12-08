import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { db as prisma } from "@/lib/db";
import { getJwtSecret } from "@/utils/jwtSecret";
import { sendServerError } from "@/utils/serverError";

export const login = async (req: Request, res: Response) => {
  const { email, password } = req.body;

  try {
    const admin = await prisma.admin.findUnique({ where: { email } });
    if (!admin) return res.status(401).json({ message: "Invalid credentials" });

    const isMatch = await bcrypt.compare(password, admin.password);
    if (!isMatch)
      return res.status(401).json({ message: "Invalid credentials" });

    const token = jwt.sign(
      { id: admin.id, email: admin.email },
      getJwtSecret(),
      {
        expiresIn: "1d",
      },
    );

    // Set cookie
    res.cookie("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      maxAge: 24 * 60 * 60 * 1000, // 1 day
      sameSite: "lax",
    });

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

    const { password: _password, ...adminData } = admin;
    res.json(adminData);
  } catch (_error) {
    res.status(500).json({ message: "Server error" });
  }
};
