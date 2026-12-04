import crypto from "node:crypto";
import argon2 from "argon2";
import type { Response } from "express";
import { ACCOUNT_STATUSES, ROLES, type AuthUser, type Role } from "@bijou/shared";
import { getEnv } from "../../config/env.js";
import { badRequest, conflict, forbidden, unauthorized } from "../../utils/errors.js";
import { SessionModel } from "./session.model.js";
import { UserModel } from "../users/user.model.js";

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createSessionToken(): string {
  return crypto.randomBytes(48).toString("base64url");
}

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function toAuthUser(user: {
  _id: unknown;
  fullName: string;
  email: string;
  phone: string | null;
  role: Role;
  accountStatus: string;
  createdAt: Date;
  updatedAt: Date;
}): AuthUser {
  return {
    id: String(user._id),
    fullName: user.fullName,
    email: user.email,
    phone: user.phone ?? null,
    role: user.role,
    accountStatus: user.accountStatus as AuthUser["accountStatus"],
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export function sessionCookieOptions() {
  const env = getEnv();
  const maxAge = env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE as "lax" | "strict" | "none",
    path: "/",
    maxAge,
  };
}

export async function createSession(params: {
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
}) {
  const env = getEnv();
  const token = createSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await SessionModel.create({
    userId: params.userId,
    tokenHash,
    expiresAt,
    revokedAt: null,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });
  return { token, expiresAt };
}

export function setSessionCookie(res: Response, token: string) {
  const env = getEnv();
  res.cookie(env.SESSION_COOKIE_NAME, token, sessionCookieOptions());
}

export function clearSessionCookie(res: Response) {
  const env = getEnv();
  res.clearCookie(env.SESSION_COOKIE_NAME, { ...sessionCookieOptions(), maxAge: undefined });
}

export async function revokeSessionByToken(token: string) {
  const tokenHash = hashSessionToken(token);
  await SessionModel.updateOne({ tokenHash, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function getSessionUser(token: string) {
  const tokenHash = hashSessionToken(token);
  const session = await SessionModel.findOne({ tokenHash, revokedAt: null, expiresAt: { $gt: new Date() } });
  if (!session) return null;
  const user = await UserModel.findById(session.userId);
  if (!user) return null;
  if (user.accountStatus !== ACCOUNT_STATUSES.ACTIVE) {
    return { user, session, suspended: true as const };
  }
  return { user, session, suspended: false as const };
}

export async function registerCustomer(input: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}) {
  const existing = await UserModel.findOne({ email: input.email.toLowerCase() });
  if (existing) throw conflict("An account with this email already exists");
  const passwordHash = await hashPassword(input.password);
  const user = await UserModel.create({
    fullName: input.fullName,
    email: input.email.toLowerCase(),
    phone: input.phone,
    passwordHash,
    role: ROLES.CUSTOMER,
    accountStatus: ACCOUNT_STATUSES.ACTIVE,
  });
  return user;
}

export async function authenticateUser(email: string, password: string) {
  const user = await UserModel.findOne({ email: email.toLowerCase() }).select("+passwordHash");
  if (!user || !user.passwordHash) throw unauthorized("Invalid email or password");
  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) throw unauthorized("Invalid email or password");
  if (user.accountStatus !== ACCOUNT_STATUSES.ACTIVE) {
    throw forbidden("Your account is not active. Please contact support.");
  }
  return user;
}

export function assertLoginRoleAllowed(role: Role) {
  // All roles can log in through the same endpoint; portal access is enforced by RBAC on routes.
  // We keep this helper for future portal-specific checks.
  if (!Object.values(ROLES).includes(role)) throw unauthorized("Invalid account role");
}

export async function authenticateWithGoogleCredential(credential: string) {
  const env = getEnv();
  if (!env.GOOGLE_CLIENT_ID) throw badRequest("Google sign-in is not configured");

  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  const payload = (await res.json().catch(() => null)) as any;
  if (!res.ok || !payload?.email) throw unauthorized("Invalid Google credential");

  const aud = String(payload.aud || "");
  if (aud !== env.GOOGLE_CLIENT_ID) throw unauthorized("Invalid Google credential");
  if (String(payload.email_verified) !== "true" && payload.email_verified !== true) {
    throw unauthorized("Google email is not verified");
  }

  const email = String(payload.email).toLowerCase().trim();
  const fullName = String(payload.name || payload.given_name || email.split("@")[0] || "Customer").trim().slice(0, 120);

  let user = await UserModel.findOne({ email });
  if (!user) {
    user = await UserModel.create({
      fullName,
      email,
      phone: null,
      passwordHash: null,
      role: ROLES.CUSTOMER,
      accountStatus: ACCOUNT_STATUSES.ACTIVE,
    });
  }

  if (user.accountStatus !== ACCOUNT_STATUSES.ACTIVE) {
    throw forbidden("Your account is not active. Please contact support.");
  }

  return user;
}
