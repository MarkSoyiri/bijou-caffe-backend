import type { Request, Response } from "express";
import mongoose from "mongoose";
import { NOTIFICATION_CHANNELS, NOTIFICATION_DELIVERY_STATUSES } from "@bijou/shared";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest, notFound } from "../../utils/errors.js";
import { NotificationModel } from "./notification.model.js";
import { getEmailProvider } from "./email.provider.js";
import { getSmsProvider } from "./sms.provider.js";
import { sanitizeProviderError } from "./email.provider.js";
import { buildOrderConfirmationEmail, buildOrderStatusEmail, buildPaymentConfirmationEmail } from "./templates.js";
import { OrderModel } from "../orders/order.model.js";
import { getEnv } from "../../config/env.js";

function mapAdminNotification(doc: any) {
  return {
    id: String(doc._id),
    userId: doc.userId ? String(doc.userId) : null,
    type: doc.type,
    title: doc.title,
    message: doc.message,
    orderReference: doc.orderReference ?? null,
    channel: doc.channel,
    status: doc.status,
    readAt: doc.readAt ? new Date(doc.readAt).toISOString() : null,
    providerRef: doc.providerRef ?? null,
    failureReason: doc.failureReason ?? null,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

export const adminListNotifications = asyncHandler(async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25) || 25));
  const skip = (page - 1) * limit;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const channel = typeof req.query.channel === "string" ? req.query.channel : undefined;
  const type = typeof req.query.type === "string" ? req.query.type : undefined;
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

  const filter: any = {};
  if (status) filter.status = status;
  if (channel) filter.channel = channel;
  if (type) filter.type = type;
  if (q) {
    filter.$or = [
      { orderReference: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
      { title: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
      { type: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } },
    ];
  }

  const [items, total] = await Promise.all([
    NotificationModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    NotificationModel.countDocuments(filter),
  ]);

  return ok(res, {
    notifications: items.map(mapAdminNotification),
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
});

export const adminRetryNotification = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) throw badRequest("Invalid notification id");
  const doc = await NotificationModel.findById(id);
  if (!doc) throw notFound("Notification not found");

  if (doc.channel === NOTIFICATION_CHANNELS.IN_APP) {
    throw badRequest("In-app notifications cannot be retried");
  }
  if (doc.channel === (NOTIFICATION_CHANNELS as any).PUSH) {
    throw badRequest("Push notifications cannot be retried manually; they are delivered automatically when the user/device is subscribed.");
  }
  if (doc.status === NOTIFICATION_DELIVERY_STATUSES.SENT) {
    return ok(res, { notification: mapAdminNotification(doc), message: "Notification was already delivered" });
  }

  // Only retry failed/skipped.
  if (![NOTIFICATION_DELIVERY_STATUSES.FAILED, NOTIFICATION_DELIVERY_STATUSES.SKIPPED].includes(doc.status as any)) {
    throw badRequest("Only failed or skipped notifications can be retried");
  }

  const order = doc.orderReference ? await OrderModel.findOne({ reference: doc.orderReference }).lean() : null;
  if (!order) throw badRequest("Related order not found for retry");

  const email = (order as any).customer?.email;
  const phone = (order as any).customer?.phone;
  const env = getEnv();
  const trackingUrl = `${env.APP_BASE_URL.replace(/\/$/, "")}/tracking/${encodeURIComponent(String((order as any).reference))}`;
  const firstName = String((order as any).customer?.fullName || "").trim().split(/\s+/)[0] || "there";

  let result: { ok: boolean; provider: string; providerRef: string | null; error?: string };

  if (doc.channel === NOTIFICATION_CHANNELS.EMAIL) {
    if (!email) throw badRequest("No customer email available for this notification");
    // Rebuild template from stored type/title/message (simple fallback to status template).
    const template = doc.type === "ORDER_PLACED"
      ? buildOrderConfirmationEmail({ firstName, orderReference: (order as any).reference, totalPesewas: (order as any).totalPesewas, fulfilmentType: (order as any).fulfilmentType, trackingUrl, items: ((order as any).items || []).map((i: any) => ({ name: i.name, quantity: i.quantity, lineTotalPesewas: i.lineTotalPesewas })) })
      : doc.type === "PAYMENT_SUCCESS"
      ? buildPaymentConfirmationEmail({ firstName, orderReference: (order as any).reference, amountPesewas: (order as any).payment?.amountPesewas ?? (order as any).totalPesewas, trackingUrl })
      : buildOrderStatusEmail({ firstName, orderReference: (order as any).reference, title: doc.title, message: doc.message, trackingUrl });
    result = await getEmailProvider().send({ to: email, subject: template.subject, html: template.html, text: template.text });
  } else if (doc.channel === NOTIFICATION_CHANNELS.SMS) {
    if (!phone) throw badRequest("No customer phone available for this notification");
    result = await getSmsProvider().send({ to: phone, body: `${doc.title}: ${doc.message}` });
  } else {
    throw badRequest("Unsupported notification channel");
  }

  doc.status = result.ok ? (NOTIFICATION_DELIVERY_STATUSES.SENT as any) : (NOTIFICATION_DELIVERY_STATUSES.FAILED as any);
  doc.providerRef = result.providerRef ?? doc.providerRef;
  doc.failureReason = result.ok ? null : (sanitizeProviderError(result.error ?? "Delivery failed") as any);
  await doc.save();

  return ok(res, { notification: mapAdminNotification(doc), retried: true, delivered: result.ok });
});
