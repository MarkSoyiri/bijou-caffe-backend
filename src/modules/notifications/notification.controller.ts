import type { Request, Response } from "express";
import mongoose from "mongoose";
import { NOTIFICATION_CHANNELS } from "@bijou/shared";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest } from "../../utils/errors.js";
import { NotificationModel } from "./notification.model.js";
import { emitToUser } from "../../sockets/emitter.js";

function mapNotification(doc: any) {
  return {
    id: String(doc._id),
    userId: doc.userId ? String(doc.userId) : null,
    type: doc.type,
    title: doc.title,
    message: doc.message,
    orderReference: doc.orderReference ?? null,
    actionUrl: doc.actionUrl ?? null,
    channel: doc.channel,
    status: doc.status,
    readAt: doc.readAt ? new Date(doc.readAt).toISOString() : null,
    providerRef: doc.providerRef ?? null,
    failureReason: doc.failureReason ?? null,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

export const listMyNotifications = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.authUser!.id;
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20) || 20));
  const skip = (page - 1) * limit;

  const filter = { userId, channel: NOTIFICATION_CHANNELS.IN_APP };
  const [items, total, unreadCount] = await Promise.all([
    NotificationModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    NotificationModel.countDocuments(filter),
    NotificationModel.countDocuments({ ...filter, readAt: null }),
  ]);

  return ok(res, {
    notifications: items.map(mapNotification),
    unreadCount,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
});

export const getMyUnreadCount = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.authUser!.id;
  const unreadCount = await NotificationModel.countDocuments({ userId, channel: NOTIFICATION_CHANNELS.IN_APP, readAt: null });
  return ok(res, { unreadCount });
});

export const markMyNotificationRead = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.authUser!.id;
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw badRequest("Invalid notification id");
  const doc = await NotificationModel.findOneAndUpdate(
    { _id: id, userId, channel: NOTIFICATION_CHANNELS.IN_APP },
    { $set: { readAt: new Date() } },
    { new: true }
  );
  if (!doc) throw badRequest("Notification not found");
  const unreadCount = await NotificationModel.countDocuments({ userId, channel: NOTIFICATION_CHANNELS.IN_APP, readAt: null });
  emitToUser(userId, "notification:unread_count", { unreadCount });
  return ok(res, { notification: mapNotification(doc), unreadCount });
});

export const markAllMyNotificationsRead = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.authUser!.id;
  await NotificationModel.updateMany(
    { userId, channel: NOTIFICATION_CHANNELS.IN_APP, readAt: null },
    { $set: { readAt: new Date() } }
  );
  emitToUser(userId, "notification:unread_count", { unreadCount: 0 });
  return ok(res, { message: "All notifications marked as read", unreadCount: 0 });
});

export const getMyNotificationPreferences = asyncHandler(async (req: Request, res: Response) => {
  const { UserModel } = await import("../users/user.model.js");
  const user = await UserModel.findById(req.authUser!.id).select("notificationPreferences").lean();
  const prefs = (user as any)?.notificationPreferences ?? {};
  return ok(res, {
    preferences: {
      promotionalEmail: Boolean(prefs.promotionalEmail),
      promotionalSms: Boolean(prefs.promotionalSms),
      // Transactional/security notifications are always enabled.
      transactionalEmail: true,
      transactionalInApp: true,
    },
  });
});

export const updateMyNotificationPreferences = asyncHandler(async (req: Request, res: Response) => {
  const { UserModel } = await import("../users/user.model.js");
  const body = (req.body ?? {}) as { promotionalEmail?: unknown; promotionalSms?: unknown };
  const updates: any = {};
  if (typeof body.promotionalEmail === "boolean") updates["notificationPreferences.promotionalEmail"] = body.promotionalEmail;
  if (typeof body.promotionalSms === "boolean") updates["notificationPreferences.promotionalSms"] = body.promotionalSms;
  if (Object.keys(updates).length === 0) throw badRequest("No valid notification preferences provided");
  const user = await UserModel.findByIdAndUpdate(req.authUser!.id, { $set: updates }, { new: true }).select("notificationPreferences").lean();
  const prefs = (user as any)?.notificationPreferences ?? {};
  return ok(res, {
    preferences: {
      promotionalEmail: Boolean(prefs.promotionalEmail),
      promotionalSms: Boolean(prefs.promotionalSms),
      transactionalEmail: true,
      transactionalInApp: true,
    },
  });
});

export const getVapidPublicKey = asyncHandler(async (_req: Request, res: Response) => {
  const { getPublicVapidKey, isPushConfigured } = await import("./push.service.js");
  return ok(res, { publicKey: getPublicVapidKey(), configured: isPushConfigured() });
});

export const getMyPushSubscriptionStatus = asyncHandler(async (req: Request, res: Response) => {
  const { getPushSubscriptionStatus } = await import("./push.service.js");
  const status = await getPushSubscriptionStatus(req.authUser!.id);
  return ok(res, status);
});

export const subscribePush = asyncHandler(async (req: Request, res: Response) => {
  const { savePushSubscription, isPushConfigured } = await import("./push.service.js");
  if (!isPushConfigured()) throw badRequest("Push notifications are not configured on the server");
  const body = (req.body ?? {}) as any;
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
  const p256dh = typeof body?.keys?.p256dh === "string" ? body.keys.p256dh.trim() : "";
  const auth = typeof body?.keys?.auth === "string" ? body.keys.auth.trim() : "";
  if (!endpoint || !p256dh || !auth) throw badRequest("Invalid push subscription payload");
  if (!/^https:\/\//i.test(endpoint)) throw badRequest("Invalid push subscription endpoint");
  const saved = await savePushSubscription({
    userId: req.authUser!.id,
    role: req.authUser!.role,
    endpoint,
    keys: { p256dh, auth },
    expirationTime: typeof body?.expirationTime === "number" ? body.expirationTime : null,
    userAgent: String(req.headers["user-agent"] || "").slice(0, 500) || null,
    deviceLabel: typeof body?.deviceLabel === "string" ? body.deviceLabel.slice(0, 120) : null,
  });
  return ok(res, { subscription: saved, message: "Push notifications enabled" });
});

export const unsubscribePush = asyncHandler(async (req: Request, res: Response) => {
  const { removePushSubscription } = await import("./push.service.js");
  const body = (req.body ?? {}) as any;
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
  if (!endpoint) throw badRequest("Subscription endpoint is required");
  const result = await removePushSubscription(req.authUser!.id, endpoint);
  return ok(res, { ...result, message: "Push notifications disabled for this device" });
});

