import { Request, Response, NextFunction } from "express";
import { getRequestToken, verifyAdminToken } from "@/utils/requestAuth";

export const verifyToken = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const token = getRequestToken(req);

  if (!token) {
    return res
      .status(401)
      .json({ message: "Access Denied: No Token Provided!" });
  }

  try {
    const verified = await verifyAdminToken(token);
    if (!verified) return res.status(401).json({ message: "Invalid Token" });
    req.user = verified;
    next();
  } catch (err) {
    next(err);
  }
};
