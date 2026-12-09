import type { Request, Response } from "express";
import { ok } from "../../utils/response.js";
import { asyncHandler } from "../../utils/async-handler.js";
import {
  authenticateUser,
  authenticateWithGoogleCredential,
  clearSessionCookie,
  createSession,
  registerCustomer,
  revokeSessionByToken,
  setSessionCookie,
  toAuthUser,
} from "./auth.service.js";
import { requestPasswordReset, resetPasswordWithToken, validatePasswordResetToken } from "./password-reset.service.js";
import { getEnv } from "../../config/env.js";

export const register = asyncHandler(async (req: Request, res: Response) => {
  const user = await registerCustomer(req.body);
  const session = await createSession({
    userId: String(user._id),
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  });
  setSessionCookie(res, session.token);
  return ok(res, { user: toAuthUser(user) }, 201);
});

export const login = asyncHandler(async (req: Request, res: Response) => {
  const { email, password } = req.body as { email: string; password: string };
  const user = await authenticateUser(email, password);
  const session = await createSession({
    userId: String(user._id),
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  });
  setSessionCookie(res, session.token);
  return ok(res, { user: toAuthUser(user) });
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  const env = getEnv();
  const token = req.cookies?.[env.SESSION_COOKIE_NAME];
  if (token && typeof token === "string") {
    await revokeSessionByToken(token);
  }
  clearSessionCookie(res);
  return ok(res, { message: "Logged out" });
});

export const google = asyncHandler(async (req: Request, res: Response) => {
  const { credential } = req.body as { credential?: string };
  if (!credential || typeof credential !== "string") {
    return res.status(400).json({ ok: false, error: { code: "BAD_REQUEST", message: "Missing Google credential" } });
  }
  const user = await authenticateWithGoogleCredential(credential);
  const session = await createSession({
    userId: String(user._id),
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  });
  setSessionCookie(res, session.token);
  return ok(res, { user: toAuthUser(user) });
});

export const me = asyncHandler(async (req: Request, res: Response) => {
  return ok(res, { user: req.authUser });
});

export const forgotPassword = asyncHandler(async (req: Request, res: Response) => {
  const { email } = req.body as { email: string };
  const result = await requestPasswordReset({
    email,
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  });
  return ok(res, result);
});

export const validateResetToken = asyncHandler(async (req: Request, res: Response) => {
  const token = String(req.query.token ?? "");
  if (!token || token.length < 16) return ok(res, { valid: false });
  const result = await validatePasswordResetToken(token);
  return ok(res, result);
});

export const resetPassword = asyncHandler(async (req: Request, res: Response) => {
  const { token, password } = req.body as { token: string; password: string };
  const result = await resetPasswordWithToken({
    token,
    password,
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  });
  clearSessionCookie(res);
  return ok(res, result);
});
