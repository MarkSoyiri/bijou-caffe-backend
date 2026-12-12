import * as webpush from "web-push";
import { getEnv } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { UserModel } from "../users/user.model.js";
import { PushSubscriptionModel } from "./push-subscription.model.js";

type PushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  orderReference?: string;
  type?: string;
};

type SaveSubscriptionInput = {
  userId: string;
  role: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  expirationTime?: number | null;
  userAgent?: string | null;
  deviceLabel?: string | null;
};

let vapidConfigured = false;

function configureVapid() {
  if (vapidConfigured) return true;
  const env = getEnv();
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return false;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

export function getPublicVapidKey(): string | null {
  const key = getEnv().VAPID_PUBLIC_KEY?.trim();
  return key || null;
}

export function isPushConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.VAPID_PUBLIC_KEY?.trim() && env.VAPID_PRIVATE_KEY?.trim() && env.VAPID_SUBJECT?.trim());
}

export async function savePushSubscription(input: SaveSubscriptionInput) {
  const endpoint = input.endpoint.trim();
  const p256dh = input.keys.p256dh.trim();
  const auth = input.keys.auth.trim();
  const doc = await PushSubscriptionModel.findOneAndUpdate(
    { endpoint },
    {
      $set: {
        userId: input.userId,
        role: input.role,
        endpoint,
        keys: { p256dh, auth },
        expirationTime: input.expirationTime ? new Date(input.expirationTime) : null,
        userAgent: input.userAgent?.slice(0, 500) || null,
        deviceLabel: input.deviceLabel?.slice(0, 120) || null,
        status: "ACTIVE",
        lastSeenAt: new Date(),
        failureReason: null,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();

  return { id: String(doc._id), endpoint: doc.endpoint, status: doc.status };
}

export async function removePushSubscription(userId: string, endpoint: string) {
  const res = await PushSubscriptionModel.updateOne(
    { userId, endpoint },
    { $set: { status: "INACTIVE", failureReason: "Unsubscribed by user", lastSeenAt: new Date() } }
  );
  return { removed: res.modifiedCount > 0 || res.matchedCount > 0 };
}

export async function getPushSubscriptionStatus(userId: string) {
  const [activeCount, latest] = await Promise.all([
    PushSubscriptionModel.countDocuments({ userId, status: "ACTIVE" }),
    PushSubscriptionModel.findOne({ userId, status: "ACTIVE" }).sort({ updatedAt: -1 }).select({ updatedAt: 1, endpoint: 1 }).lean(),
  ]);
  return {
    subscribed: activeCount > 0,
    activeCount,
    lastUpdatedAt: latest?.updatedAt ?? null,
    configured: isPushConfigured(),
  };
}

async function sendToSubscription(sub: any, payload: PushPayload) {
  if (!configureVapid()) {
    logger.warn({ userId: String(sub.userId || ""), type: payload.type || null }, "push.send_skipped_not_configured");
    return { ok: false as const, skipped: true as const, reason: "not_configured" as const };
  }
  const endpointHost = safeEndpointHost(sub.endpoint);
  try {
    const response = await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        expirationTime: sub.expirationTime ? new Date(sub.expirationTime).getTime() : null,
        keys: { p256dh: sub.keys?.p256dh, auth: sub.keys?.auth },
      } as any,
      JSON.stringify(payload),
      { TTL: 300, urgency: "high" }
    );
    await PushSubscriptionModel.updateOne(
      { _id: sub._id },
      { $set: { lastSuccessAt: new Date(), lastFailureAt: null, failureReason: null, lastSeenAt: new Date(), status: "ACTIVE" } }
    );
    logger.info({
      event: "push.send_ok",
      type: payload.type || null,
      userId: String(sub.userId || ""),
      role: sub.role || null,
      subscriptionId: String(sub._id),
      endpointHost,
      statusCode: (response as any)?.statusCode ?? null,
    }, "push.send_ok");
    return { ok: true as const, statusCode: (response as any)?.statusCode ?? null };
  } catch (err: any) {
    const statusCode = err?.statusCode ?? err?.status ?? null;
    const message = String(err?.body || err?.message || "Push delivery failed").slice(0, 300);
    const gone = statusCode === 404 || statusCode === 410;
    await PushSubscriptionModel.updateOne(
      { _id: sub._id },
      {
        $set: {
          lastFailureAt: new Date(),
          failureReason: gone ? `Expired/unsubscribed (${statusCode})` : `${statusCode ?? "ERR"}: ${message}`.slice(0, 300),
          status: gone ? "INACTIVE" : "ACTIVE",
          lastSeenAt: new Date(),
        },
      }
    );
    logger.warn({
      event: "push.send_failed",
      type: payload.type || null,
      userId: String(sub.userId || ""),
      role: sub.role || null,
      subscriptionId: String(sub._id),
      endpointHost,
      statusCode,
      gone,
      reason: gone ? "expired_or_unsubscribed" : "delivery_failed",
    }, "push.send_failed");
    return { ok: false as const, gone, statusCode, reason: message };
  }
}

function safeEndpointHost(endpoint: string) {
  try { return new URL(endpoint).host; } catch { return "invalid-endpoint"; }
}

export async function sendPushToUserIds(userIds: string[], payload: PushPayload) {
  const unique = Array.from(new Set(userIds.filter(Boolean).map(String)));
  if (unique.length === 0) return { sent: 0, failed: 0, skipped: 0, reason: "no_recipients" as const };
  if (!isPushConfigured()) {
    logger.warn({ event: "push.send_skipped", type: payload.type || null, recipientCount: unique.length, reason: "not_configured" }, "push.send_skipped");
    return { sent: 0, failed: 0, skipped: unique.length, reason: "not_configured" as const };
  }

  const subs = await PushSubscriptionModel.find({ userId: { $in: unique }, status: "ACTIVE" }).lean();
  if (subs.length === 0) {
    logger.info({ event: "push.send_skipped", type: payload.type || null, recipientCount: unique.length, reason: "no_active_subscriptions" }, "push.send_skipped");
    return { sent: 0, failed: 0, skipped: unique.length, reason: "no_active_subscriptions" as const };
  }

  let sent = 0;
  let failed = 0;
  for (const sub of subs) {
    const res = await sendToSubscription(sub, payload);
    if (res.ok) sent += 1;
    else if (!("skipped" in res)) failed += 1;
  }
  logger.info({ event: "push.send_summary", type: payload.type || null, recipientCount: unique.length, subscriptionCount: subs.length, sent, failed }, "push.send_summary");
  return { sent, failed, skipped: 0, reason: null as null };
}

export async function sendPushToRoles(roles: string[], payload: PushPayload) {
  if (!isPushConfigured()) return { sent: 0, failed: 0, skipped: 0, reason: "not_configured" as const };
  const users = await UserModel.find({ role: { $in: roles }, isActive: true }).select({ _id: 1 }).lean();
  const ids = users.map((u: any) => String(u._id));
  return sendPushToUserIds(ids, payload);
}

export async function sendPushToUser(userId: string, payload: PushPayload) {
  return sendPushToUserIds([userId], payload);
}
