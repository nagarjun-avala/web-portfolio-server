import express, { urlencoded } from "express";
import helmet from "helmet";
import compression from "compression";
import cors from "cors";
import morgan from "morgan";
import { globalLimiter } from "@/middleware/rateLimiter";

import routes from "@/routes/index";
import uploadRoutes from "@/routes/upload.route"; // Import upload routes
import authRoutes from "@/routes/auth.routes"; // Import auth routes
import requestLogger from "@/middleware/requestLogger";
import errorCapture from "@/middleware/errorCapture";
import cookieParser from "cookie-parser";
import { APP_COMMIT, APP_VERSION } from "@/utils/version";

export const createServer = () => {
  const app = express();

  // 1. Middleware
  // Number of reverse proxies in front of the app. Must match the real
  // deployment: if clients can reach the app directly, set TRUST_PROXY=0 so
  // they cannot spoof X-Forwarded-For to dodge rate limits.
  const trustProxy = Number.parseInt(process.env.TRUST_PROXY ?? "1", 10);
  app.set("trust proxy", Number.isNaN(trustProxy) ? 1 : trustProxy);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    }),
  );

  const allowedOrigins = process.env.CORS_ORIGINS?.split(",") || [];

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error("CORS not allowed, Orgin: " + origin));
        }
      },
      credentials: true,
    }),
  );

  // Room for long blog posts and full backups (the default is 100 KB).
  app.use(express.json({ limit: "5mb" }));
  app.use(compression());
  app.use(urlencoded({ extended: true, limit: "1mb" }));

  app.use(cookieParser()); // Add cookie parser

  if (process.env.NODE_ENV !== "production") {
    app.use(
      morgan("short", {
        skip: (req) => req.originalUrl === "/favicon.ico",
      }),
    );
  }

  // Rate Limiting (Basic DDoS protection) — must be before static files
  app.use(globalLimiter);
  app.use(requestLogger); // 👈 MUST be early

  // 2. Routes
  // Health check under /api, so clients that only reach /api (such as the
  // admin dashboard through its proxy) can check it too.
  // It also reports the running version, which the admin shows in its footer.
  const health = (_req: express.Request, res: express.Response) =>
    res.json({
      status: "ok",
      version: APP_VERSION,
      commit: APP_COMMIT,
      timestamp: new Date(),
    });
  app.get("/api/health", health);
  app.use("/api", routes);
  app.use("/api/auth", authRoutes); // Register auth routes
  app.use("/api/upload", uploadRoutes); // Register upload routes

  // 3. Health Check
  app.get("/", health);

  // 4. Global Error Handler
  app.use(errorCapture);

  // fallback 404
  app.use((_req, res) => res.status(404).json({ error: "Not found" }));

  return app;
};
