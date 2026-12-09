import crypto from "node:crypto";
import { getEnv } from "../../config/env.js";
import { badRequest } from "../../utils/errors.js";
import { logger } from "../../config/logger.js";
import { hashPassword, hashSessionToken } from "./auth.service.js";
import { PasswordResetTokenModel } from "./password-reset-token.model.js";
import { UserModel } from "../users/user.model.js";
import { SessionModel } from "./session.model.js";
import { getEmailProvider, maskEmail } from "../notifications/email.provider.js";
import { buildPasswordResetEmail } from "../notifications/templates.js";

function createPasswordResetToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

function hashResetToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function buildResetUrl(token: string): string {
  const env = getEnv();
  const base = env.APP_BASE_URL.replace(/\/$/, "");
  return `${base}/reset-password?token=${encodeURIComponent(token)}`;
}

export async function requestPasswordReset(input: {
  email: string;
  ipAddress: string | null;
  userAgent: string | null;
}) {
  const generic = {
    message: "If an account with that email exists, a password reset link has been sent.",
  };

  const email = input.email.trim().toLowerCase();
  const user = await UserModel.findOne({ email });
  if (!user) {
    return generic;
  }

  // Do not reveal account status details; but do not send reset for missing/disabled accounts.
  if (user.accountStatus !== "ACTIVE") {
    logger.info({ userId: String(user._id) }, "password_reset.skipped_inactive_account");
    return generic;
  }

  const env = getEnv();
  const token = createPasswordResetToken();
  const tokenHash = hashResetToken(token);
  const expiresAt = new Date(Date.now() + env.PASSWORD_RESET_TTL_MINUTES * 60 * 1000);

  // Invalidate previous unused tokens for this user.
  await PasswordResetTokenModel.updateMany(
    { userId: user._id, usedAt: null },
    { $set: { usedAt: new Date() } }
  );

  await PasswordResetTokenModel.create({
    userId: user._id,
    tokenHash,
    expiresAt,
    usedAt: null,
    requestedIp: input.ipAddress,
    requestedUserAgent: input.userAgent,
  });

  const resetUrl = buildResetUrl(token);
  const emailProvider = getEmailProvider();
  const template = buildPasswordResetEmail({
    recipientName: user.fullName || "there",
    resetUrl,
    expiresInMinutes: env.PASSWORD_RESET_TTL_MINUTES,
  });

  const result = await emailProvider.send({
    to: user.email,
    subject: template.subject,
    html: template.html,
    text: template.text,
  });

  if (!result.ok) {
    // Do not expose token or delivery details to client. Log safely.
    logger.warn(
      { userId: String(user._id), email: maskEmail(user.email), provider: result.provider, reason: result.error ?? "unknown" },
      "password_reset.email_not_delivered"
    );
  } else {
    logger.info({ userId: String(user._id), provider: result.provider }, "password_reset.email_dispatched");
  }

  return generic;
}

export async function validatePasswordResetToken(token: string) {
  const tokenHash = hashResetToken(token);
  const record = await PasswordResetTokenModel.findOne({ tokenHash });
  if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) {
    return { valid: false as const };
  }
  const user = await UserModel.findById(record.userId).select("_id accountStatus");
  if (!user || user.accountStatus !== "ACTIVE") {
    return { valid: false as const };
  }
  return { valid: true as const };
}

export async function resetPasswordWithToken(input: {
  token: string;
  password: string;
  ipAddress: string | null;
  userAgent: string | null;
}) {
  const tokenHash = hashResetToken(input.token);
  const now = new Date();

  // Atomic single-use consume.
  const record = await PasswordResetTokenModel.findOneAndUpdate(
    { tokenHash, usedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
    { new: false }
  );

  if (!record) {
    throw badRequest("This password reset link is invalid or has expired. Please request a new one.");
  }

  const user = await UserModel.findById(record.userId).select("+passwordHash");
  if (!user || user.accountStatus !== "ACTIVE") {
    throw badRequest("This password reset link is invalid or has expired. Please request a new one.");
  }

  user.passwordHash = await hashPassword(input.password);
  await user.save();

  // Invalidate all existing sessions for this user.
  await SessionModel.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: now } });

  // Invalidate any other unused reset tokens for this user.
  await PasswordResetTokenModel.updateMany(
    { userId: user._id, usedAt: null, _id: { $ne: record._id } },
    { $set: { usedAt: now } }
  );

  logger.info({ userId: String(user._id) }, "password_reset.completed");
  return { message: "Your password has been reset successfully. Please sign in with your new password." };
}
