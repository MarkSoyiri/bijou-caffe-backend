import type { NextFunction, Request, Response } from "express";
import { getEnv } from "../config/env.js";
import { unauthorized, forbidden } from "../utils/errors.js";
import { clearSessionCookie, getSessionUser, toAuthUser } from "../modules/auth/auth.service.js";

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  try {
    const env = getEnv();
    const token = req.cookies?.[env.SESSION_COOKIE_NAME];
    if (!token || typeof token !== "string") {
      return next(unauthorized());
    }
    const result = await getSessionUser(token);
    if (!result) {
      clearSessionCookie(res);
      return next(unauthorized("Invalid or expired session"));
    }
    if (result.suspended) {
      clearSessionCookie(res);
      return next(forbidden("Your account is not active. Please contact support."));
    }
    req.authUser = toAuthUser(result.user);
    req.sessionId = String(result.session._id);
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuthenticate(req: Request, res: Response, next: NextFunction) {
  try {
    const env = getEnv();
    const token = req.cookies?.[env.SESSION_COOKIE_NAME];
    if (!token || typeof token !== "string") return next();
    const result = await getSessionUser(token);
    if (!result || result.suspended) return next();
    req.authUser = toAuthUser(result.user);
    req.sessionId = String(result.session._id);
    return next();
  } catch {
    return next();
  }
}
