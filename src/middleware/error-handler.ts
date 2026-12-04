import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError } from "../utils/errors.js";
import { logger } from "../config/logger.js";
import { getEnv } from "../config/env.js";
import { formatZodError } from "./validate.js";

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({ ok: false, error: { code: "NOT_FOUND", message: "Route not found" } });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const env = getEnv();

  if (err instanceof AppError) {
    if (err.statusCode >= 500) logger.error({ err }, "app_error");
    return res.status(err.statusCode).json({
      ok: false,
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "Invalid request", details: formatZodError(err) },
    });
  }

  // Mongoose duplicate key
  if (typeof err === "object" && err && (err as any).code === 11000) {
    return res.status(409).json({
      ok: false,
      error: { code: "CONFLICT", message: "Resource already exists" },
    });
  }

  logger.error({ err }, "unhandled_error");
  const message = env.NODE_ENV === "production" ? "Internal server error" : (err as Error)?.message || "Internal server error";
  return res.status(500).json({ ok: false, error: { code: "INTERNAL_ERROR", message } });
}
