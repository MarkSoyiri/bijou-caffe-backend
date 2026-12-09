import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { getEnv } from "./config/env.js";
import { requestLogger } from "./middleware/request-logger.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { adminRouter } from "./modules/admins/admin.routes.js";
import { riderRouter } from "./modules/riders/rider.routes.js";
import { notificationRouter } from "./modules/notifications/notification.routes.js";
import { productRouter } from "./modules/products/product.routes.js";
import { menuRouter } from "./modules/menu/menu.routes.js";
import { eventRouter } from "./modules/events/event.routes.js";
import { experienceRouter } from "./modules/experiences/experience.routes.js";
import { promotionRouter } from "./modules/promotions/promotion.routes.js";
import { orderRouter } from "./modules/orders/order.routes.js";
import { paymentRouter } from "./modules/payments/payment.routes.js";
import { settingsRouter } from "./modules/settings/settings.routes.js";
import { contactRouter } from "./modules/contact/contact.routes.js";
import { ok } from "./utils/response.js";
import { getUploadDir } from "./modules/media/media.service.js";
import fs from "node:fs";

export function createApp() {
  const env = getEnv();
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(requestLogger);
  // Paystack webhook requires raw body for signature verification (covers /webhook and /webhook/paystack).
  app.use("/api/v1/payments/webhook", express.raw({ type: "application/json" }));
  const jsonParser = express.json({ limit: "1mb" });
  app.use((req, res, next) => {
    if (req.originalUrl.startsWith("/api/v1/payments/webhook")) return next();
    return jsonParser(req, res, next);
  });
  app.use(cookieParser());

  const origins = env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
  app.use(
    cors({
      origin(origin, cb) {
        if (!origin || origins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
    }),
  );

  const uploadDir = getUploadDir();
  try {
    fs.mkdirSync(uploadDir, { recursive: true });
  } catch {
    // Serverless/read-only filesystems (e.g. Vercel) may not allow this path.
  }
  app.use("/uploads", express.static(uploadDir));

  const generalLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    // Payment webhooks are signature-verified and must not be dropped by the
    // general per-IP limiter; Paystack can burst several events at once.
    skip: (req) => req.originalUrl.startsWith("/api/v1/payments/webhook"),
    message: { ok: false, error: { code: "RATE_LIMITED", message: "Too many requests" } },
  });
  const authLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: { code: "RATE_LIMITED", message: "Too many authentication attempts" } },
  });
  const contactLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: Math.max(5, Math.min(20, env.AUTH_RATE_LIMIT_MAX)),
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: { code: "RATE_LIMITED", message: "Too many contact submissions. Please try again later." } },
  });

  app.use("/api/v1", generalLimiter);

  app.get("/api/v1/health", (_req, res) => ok(res, { status: "ok", timestamp: new Date().toISOString() }));

  app.use("/api/v1/auth/register", authLimiter);
  app.use("/api/v1/auth/login", authLimiter);
  app.use("/api/v1/auth/google", authLimiter);
  app.use("/api/v1/auth/forgot-password", authLimiter);
  app.use("/api/v1/auth/reset-password", authLimiter);
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1/menu", menuRouter);
  app.use("/api/v1/products", productRouter);
  app.use("/api/v1/events", eventRouter);
  app.use("/api/v1/experiences", experienceRouter);
  app.use("/api/v1/promotions", promotionRouter);
  app.use("/api/v1/orders", orderRouter);
  app.use("/api/v1/payments", paymentRouter);
  app.use("/api/v1/settings", settingsRouter);
  app.use("/api/v1/contact", contactLimiter, contactRouter);
  app.use("/api/v1/notifications", notificationRouter);
  app.use("/api/v1/admin", adminRouter);
  app.use("/api/v1/rider", riderRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
