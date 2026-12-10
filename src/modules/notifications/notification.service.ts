import mongoose from "mongoose";
import { NOTIFICATION_CHANNELS, NOTIFICATION_DELIVERY_STATUSES, NOTIFICATION_TYPES } from "@bijou/shared";
import { logger } from "../../config/logger.js";
import { getEnv } from "../../config/env.js";
import { NotificationModel } from "./notification.model.js";
import { getEmailProvider } from "./email.provider.js";
import { getSmsProvider } from "./sms.provider.js";
import { buildOrderConfirmationEmail, buildOrderStatusEmail, buildPaymentConfirmationEmail } from "./templates.js";
import { sendPushToRoles, sendPushToUser } from "./push.service.js";
import { UserModel } from "../users/user.model.js";
import { OrderModel } from "../orders/order.model.js";

export type NotificationEvent =
  | "PAYMENT_SUCCESSFUL"
  | "PAYMENT_FAILED"
  | "ORDER_RECEIVED"
  | "ORDER_CONFIRMED"
  | "ORDER_PREPARING"
  | "READY_FOR_PICKUP"
  | "RIDER_ASSIGNED"
  | "RIDER_ACCEPTED"
  | "RIDER_REJECTED"
  | "ORDER_COLLECTED"
  | "OUT_FOR_DELIVERY"
  | "ORDER_DELIVERED"
  | "DELIVERY_FAILED"
  | "ORDER_CANCELLED"
  | "NO_RIDER_AVAILABLE";

type EventPayload = {
  orderReference: string;
  userId?: string | null;
  phone?: string | null;
  email?: string | null;
  reason?: string | null;
};

type EventConfig = {
  type: string;
  title: string;
  message: (ctx: { orderReference: string; fulfilmentType?: string; reason?: string | null }) => string;
  email?: "ORDER_CONFIRMATION" | "PAYMENT_CONFIRMATION" | "STATUS";
  sms?: boolean;
  customerFacing: boolean;
};

function getEventConfig(event: NotificationEvent, fulfilmentType?: string): EventConfig | null {
  const isPickup = fulfilmentType === "PICKUP";
  const map: Record<NotificationEvent, EventConfig | null> = {
    ORDER_RECEIVED: {
      type: NOTIFICATION_TYPES.ORDER_PLACED,
      title: "Your order has been received!",
      message: ({ orderReference }) => `We’ve received your order ${orderReference}, but it isn’t confirmed yet. Please complete your payment to confirm your order.`,
      email: "ORDER_CONFIRMATION",
      sms: false,
      customerFacing: true,
    },
    PAYMENT_SUCCESSFUL: {
      type: NOTIFICATION_TYPES.PAYMENT_SUCCESS,
      title: "Your order is confirmed!",
      message: ({ orderReference }) => `Your payment for order ${orderReference} was successful and your order is now confirmed. We’re getting everything ready for you!`,
      email: "PAYMENT_CONFIRMATION",
      sms: false,
      customerFacing: true,
    },
    PAYMENT_FAILED: {
      type: NOTIFICATION_TYPES.PAYMENT_FAILED,
      title: "Payment not completed",
      message: ({ orderReference }) => `Your payment for order ${orderReference} wasn’t completed. Your order is still saved, but it hasn’t been confirmed. Please try again to complete your order.`,
      email: "STATUS",
      sms: false,
      customerFacing: true,
    },
    ORDER_CONFIRMED: {
      type: NOTIFICATION_TYPES.ORDER_CONFIRMED,
      title: "Order confirmed",
      message: ({ orderReference }) => `Bijou Caffe has confirmed your order ${orderReference}.`,
      email: "STATUS",
      sms: false,
      customerFacing: true,
    },
    ORDER_PREPARING: {
      type: NOTIFICATION_TYPES.ORDER_PREPARING,
      title: "Order being prepared",
      message: ({ orderReference }) => `Your order ${orderReference} is now being prepared.`,
      email: "STATUS",
      sms: false,
      customerFacing: true,
    },
    READY_FOR_PICKUP: {
      type: NOTIFICATION_TYPES.ORDER_READY_FOR_PICKUP,
      title: isPickup ? "Ready for pickup" : "Order ready",
      message: ({ orderReference }) => isPickup
        ? `Your order ${orderReference} is ready for pickup at Bijou Caffe.`
        : `Your order ${orderReference} is ready and will be handed to a rider shortly.`,
      email: isPickup ? "STATUS" : undefined,
      sms: false,
      customerFacing: isPickup,
    },
    RIDER_ASSIGNED: {
      type: NOTIFICATION_TYPES.RIDER_ASSIGNED,
      title: "Rider assigned",
      message: ({ orderReference }) => `A rider has been assigned to your order ${orderReference}.`,
      email: "STATUS",
      sms: false,
      customerFacing: true,
    },
    RIDER_ACCEPTED: {
      // Internal/operational; no customer-facing duplicate noise beyond assignment.
      type: "RIDER_ACCEPTED",
      title: "Rider accepted",
      message: ({ orderReference }) => `A rider accepted order ${orderReference}.`,
      email: undefined,
      sms: false,
      customerFacing: false,
    },
    RIDER_REJECTED: {
      type: "RIDER_REJECTED",
      title: "Rider update",
      message: ({ orderReference }) => `We're reassigning a rider for order ${orderReference}.`,
      email: undefined,
      sms: false,
      customerFacing: false,
    },
    ORDER_COLLECTED: {
      // Internal milestone (rider collected). Customer gets out-for-delivery next.
      type: "ORDER_COLLECTED",
      title: "Order collected",
      message: ({ orderReference }) => `Your order ${orderReference} has been collected by the rider.`,
      email: undefined,
      sms: false,
      customerFacing: false,
    },
    OUT_FOR_DELIVERY: {
      type: NOTIFICATION_TYPES.ORDER_OUT_FOR_DELIVERY,
      title: "Out for delivery",
      message: ({ orderReference }) => `Your order ${orderReference} is out for delivery.`,
      email: "STATUS",
      sms: false,
      customerFacing: true,
    },
    ORDER_DELIVERED: {
      type: NOTIFICATION_TYPES.ORDER_DELIVERED,
      title: "Order delivered",
      message: ({ orderReference }) => `Your order ${orderReference} has been delivered. Enjoy your meal!`,
      email: "STATUS",
      sms: false,
      customerFacing: true,
    },
    DELIVERY_FAILED: {
      type: NOTIFICATION_TYPES.ORDER_CANCELLED,
      title: "Delivery issue",
      message: ({ orderReference, reason }) => `There was an issue delivering order ${orderReference}.${reason ? ` ${reason}` : ""} Our team will follow up.`,
      email: "STATUS",
      sms: false,
      customerFacing: true,
    },
    ORDER_CANCELLED: {
      type: NOTIFICATION_TYPES.ORDER_CANCELLED,
      title: "Order cancelled",
      message: ({ orderReference, reason }) => `Your order ${orderReference} was cancelled.${reason ? ` Reason: ${reason}` : ""} If you need help, please contact Bijou Caffe.`,
      email: "STATUS",
      sms: false,
      customerFacing: true,
    },
    NO_RIDER_AVAILABLE: {
      type: "NO_RIDER_AVAILABLE",
      title: "Rider assignment delayed",
      message: ({ orderReference }) => `We're still assigning a rider for order ${orderReference}.`,
      email: undefined,
      sms: false,
      customerFacing: false,
    },
  };
  return map[event] ?? null;
}

function buildTrackingUrl(orderReference: string): string {
  const env = getEnv();
  const base = env.APP_BASE_URL.replace(/\/$/, "");
  return `${base}/tracking/${encodeURIComponent(orderReference)}`;
}

function safeFailureReason(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return reason.replace(/[A-Za-z0-9_\-]{24,}/g, "[redacted]").slice(0, 300);
}

async function createDedupeRecord(input: {
  userId: string | null;
  type: string;
  title: string;
  message: string;
  orderReference: string | null;
  orderId: string | null;
  channel: "IN_APP" | "EMAIL" | "SMS" | "PUSH";
  status: "PENDING" | "SENT" | "FAILED" | "SKIPPED";
  dedupeKey: string;
  providerRef?: string | null;
  failureReason?: string | null;
}) {
  try {
    const doc = await NotificationModel.create({
      userId: input.userId && mongoose.isValidObjectId(input.userId) ? input.userId : null,
      type: input.type,
      title: input.title,
      message: input.message,
      orderReference: input.orderReference,
      orderId: input.orderId && mongoose.isValidObjectId(input.orderId) ? input.orderId : null,
      channel: input.channel,
      status: input.status,
      readAt: null,
      providerRef: input.providerRef ?? null,
      failureReason: safeFailureReason(input.failureReason),
      dedupeKey: input.dedupeKey,
    });
    return doc;
  } catch (err: any) {
    // Duplicate key means already handled.
    if (err?.code === 11000) return null;
    throw err;
  }
}

async function sendEmailForEvent(params: {
  to: string;
  event: NotificationEvent;
  config: EventConfig;
  message: string;
  order: any;
}) {
  const emailProvider = getEmailProvider();
  const trackingUrl = buildTrackingUrl(params.order.reference);
  const firstName = String(params.order.customer?.fullName || "").trim().split(/\s+/)[0] || "there";

  let template: { subject: string; html: string; text: string };
  if (params.config.email === "ORDER_CONFIRMATION") {
    template = buildOrderConfirmationEmail({
      firstName,
      orderReference: params.order.reference,
      totalPesewas: params.order.totalPesewas,
      fulfilmentType: params.order.fulfilmentType,
      trackingUrl,
      paymentUrl: trackingUrl,
      items: (params.order.items || []).map((i: any) => ({ name: i.name, quantity: i.quantity, lineTotalPesewas: i.lineTotalPesewas })),
    });
  } else if (params.config.email === "PAYMENT_CONFIRMATION") {
    template = buildPaymentConfirmationEmail({
      firstName,
      orderReference: params.order.reference,
      amountPesewas: params.order.payment?.amountPesewas ?? params.order.totalPesewas,
      trackingUrl,
    });
  } else {
    template = buildOrderStatusEmail({
      firstName,
      orderReference: params.order.reference,
      title: params.config.title,
      message: params.message,
      trackingUrl,
    });
  }

  return emailProvider.send({ to: params.to, subject: template.subject, html: template.html, text: template.text });
}

async function sendSmsForEvent(params: { to: string; message: string }) {
  const smsProvider = getSmsProvider();
  return smsProvider.send({ to: params.to, body: params.message });
}

async function sendRolePushDeduped(params: {
  roles: string[];
  title: string;
  body: string;
  url: string;
  tag?: string;
  orderReference?: string | null;
  orderId?: string | null;
  type: string;
  dedupeDiscriminator: string;
}) {
  const dedupeKey = `push:${params.type}:${params.dedupeDiscriminator}:roles:${params.roles.slice().sort().join(",")}`;
  const record = await createDedupeRecord({
    userId: null,
    type: params.type,
    title: params.title,
    message: params.body,
    orderReference: params.orderReference ?? null,
    orderId: params.orderId ?? null,
    channel: NOTIFICATION_CHANNELS.PUSH,
    status: NOTIFICATION_DELIVERY_STATUSES.PENDING,
    dedupeKey,
  });
  if (!record) return { sent: 0, failed: 0, skipped: 0 };
  const result = await sendPushToRoles(params.roles, {
    title: params.title,
    body: params.body,
    url: params.url,
    tag: params.tag,
    orderReference: params.orderReference ?? undefined,
    type: params.type,
  });
  await NotificationModel.updateOne(
    { _id: record._id },
    { $set: { status: result.sent > 0 ? NOTIFICATION_DELIVERY_STATUSES.SENT : NOTIFICATION_DELIVERY_STATUSES.SKIPPED, failureReason: result.sent > 0 ? null : "No active push subscriptions" } }
  );
  return result;
}

export async function emitOrderNotification(event: NotificationEvent, payload: EventPayload) {
  try {
    const order = await OrderModel.findOne({ reference: payload.orderReference }).lean();
    if (!order) {
      logger.warn({ event, orderReference: payload.orderReference }, "notification.order_not_found");
      return;
    }

    const config = getEventConfig(event, (order as any).fulfilmentType);
    if (!config || !config.customerFacing) {
      logger.info({ notification: event, orderReference: payload.orderReference }, "order.notification");
      return;
    }

    const userId = payload.userId ?? ((order as any).userId ? String((order as any).userId) : null);
    const email = payload.email ?? (order as any).customer?.email ?? null;
    const phone = payload.phone ?? (order as any).customer?.phone ?? null;
    const orderId = String((order as any)._id);
    const message = config.message({ orderReference: payload.orderReference, fulfilmentType: (order as any).fulfilmentType, reason: payload.reason ?? null });

    const dedupeDiscriminator = (config.type === NOTIFICATION_TYPES.PAYMENT_SUCCESS || config.type === NOTIFICATION_TYPES.PAYMENT_FAILED)
      ? String((order as any).payment?.reference || payload.orderReference || orderId)
      : orderId;
    // In-app notification (only when we have a user account).
    if (userId) {
      const inAppDedupe = `inapp:${config.type}:${dedupeDiscriminator}:${userId}`;
      const inApp = await createDedupeRecord({
        userId,
        type: config.type,
        title: config.title,
        message,
        orderReference: payload.orderReference,
        orderId,
        channel: NOTIFICATION_CHANNELS.IN_APP,
        status: NOTIFICATION_DELIVERY_STATUSES.SENT,
        dedupeKey: inAppDedupe,
      });
      if (inApp) {
        logger.info({ notification: event, orderReference: payload.orderReference, channel: "IN_APP" }, "notification.created");
      }
    }

    // Email notification.
    if (email && typeof email === "string") {
      const emailDedupe = `email:${config.type}:${dedupeDiscriminator}:${email.toLowerCase()}`;
      const emailRecord = await createDedupeRecord({
        userId,
        type: config.type,
        title: config.title,
        message,
        orderReference: payload.orderReference,
        orderId,
        channel: NOTIFICATION_CHANNELS.EMAIL,
        status: NOTIFICATION_DELIVERY_STATUSES.PENDING,
        dedupeKey: emailDedupe,
      });
      if (emailRecord) {
        try {
          const result = await withTimeout(sendEmailForEvent({ to: email, event, config, message, order }), 8000);
          await NotificationModel.updateOne(
            { _id: emailRecord._id },
            { $set: { status: result.ok ? NOTIFICATION_DELIVERY_STATUSES.SENT : NOTIFICATION_DELIVERY_STATUSES.FAILED, providerRef: result.providerRef ?? null, failureReason: safeFailureReason(result.error ?? null) } }
          );
        } catch (err) {
          await NotificationModel.updateOne(
            { _id: emailRecord._id },
            { $set: { status: NOTIFICATION_DELIVERY_STATUSES.FAILED, failureReason: safeFailureReason(err instanceof Error ? err.message : "Email delivery failed") } }
          );
        }
      }
    }

    // SMS notification (only if provider configured; safe no-op otherwise is not recorded as "sent").
    if (phone && config.sms) {
      const smsDedupe = `sms:${config.type}:${dedupeDiscriminator}:${String(phone)}`;
      const smsRecord = await createDedupeRecord({
        userId,
        type: config.type,
        title: config.title,
        message,
        orderReference: payload.orderReference,
        orderId,
        channel: NOTIFICATION_CHANNELS.SMS,
        status: NOTIFICATION_DELIVERY_STATUSES.PENDING,
        dedupeKey: smsDedupe,
      });
      if (smsRecord) {
        try {
          const result = await withTimeout(sendSmsForEvent({ to: phone, message: `${config.title}: ${message}` }), 8000);
          await NotificationModel.updateOne(
            { _id: smsRecord._id },
            { $set: { status: result.ok ? NOTIFICATION_DELIVERY_STATUSES.SENT : (getSmsProvider().name === "none" ? NOTIFICATION_DELIVERY_STATUSES.SKIPPED : NOTIFICATION_DELIVERY_STATUSES.FAILED), providerRef: result.providerRef ?? null, failureReason: safeFailureReason(result.error ?? null) } }
          );
        } catch (err) {
          await NotificationModel.updateOne(
            { _id: smsRecord._id },
            { $set: { status: NOTIFICATION_DELIVERY_STATUSES.FAILED, failureReason: safeFailureReason(err instanceof Error ? err.message : "SMS delivery failed") } }
          );
        }
      }
    }

    // Web Push (non-blocking for the order flow; failures are handled inside push service).
    const pushUrl = buildTrackingUrl(payload.orderReference);
    const pushTag = `bijou-${config.type}-${dedupeDiscriminator}`;

    // Customer push (existing in-app target user).
    if (userId && config.customerFacing) {
      const pushDedupe = `push:${config.type}:${dedupeDiscriminator}:${userId}`;
      const pushRecord = await createDedupeRecord({
        userId,
        type: config.type,
        title: config.title,
        message,
        orderReference: payload.orderReference,
        orderId,
        channel: "PUSH" as any,
        status: NOTIFICATION_DELIVERY_STATUSES.PENDING,
        dedupeKey: pushDedupe,
      });
      if (pushRecord) {
        const r = await sendPushToUser(userId, { title: config.title, body: message, url: pushUrl, tag: pushTag, orderReference: payload.orderReference, type: config.type });
        await NotificationModel.updateOne(
          { _id: pushRecord._id },
          { $set: { status: r.sent > 0 ? NOTIFICATION_DELIVERY_STATUSES.SENT : NOTIFICATION_DELIVERY_STATUSES.SKIPPED, failureReason: r.sent > 0 ? null : "No active push subscription" } }
        );
      }
    }

    // Staff push for key operational events.
    const adminOrderUrl = payload.orderReference ? `/admin/orders?ref=${encodeURIComponent(payload.orderReference)}` : "/admin/orders";
    if (event === "ORDER_RECEIVED") {
      await sendRolePushDeduped({
        roles: ["ADMIN", "MANAGER"],
        title: "New order received",
        body: `Order ${payload.orderReference} was received and is awaiting payment/confirmation.`,
        dedupeDiscriminator,
        orderReference: payload.orderReference,
        orderId,
        type: config.type,
        url: adminOrderUrl,
        tag: pushTag,
      });
      await sendRolePushDeduped({
        roles: ["KITCHEN", "ADMIN"],
        title: "New order for kitchen",
        body: `Order ${payload.orderReference} has been placed. Watch for payment confirmation before preparation.`,
        dedupeDiscriminator,
        orderReference: payload.orderReference,
        orderId,
        type: config.type,
        url: "/admin/kitchen",
        tag: `${pushTag}:kitchen`,
      });
    }
    if (event === "PAYMENT_SUCCESSFUL") {
      await sendRolePushDeduped({
        roles: ["ADMIN", "MANAGER", "KITCHEN"],
        title: "Payment confirmed",
        body: `Order ${payload.orderReference} payment was confirmed.`,
        dedupeDiscriminator,
        orderReference: payload.orderReference,
        orderId,
        type: config.type,
        url: adminOrderUrl,
        tag: `${pushTag}:paid`,
      });
    }
    if (event === "ORDER_CANCELLED" || event === "DELIVERY_FAILED") {
      await sendRolePushDeduped({
        roles: ["ADMIN", "MANAGER", "KITCHEN"],
        title: event === "ORDER_CANCELLED" ? "Order cancelled" : "Delivery failed",
        body: `Order ${payload.orderReference}: ${message}`,
        dedupeDiscriminator,
        orderReference: payload.orderReference,
        orderId,
        type: config.type,
        url: adminOrderUrl,
        tag: `${pushTag}:alert`,
      });
    }

    logger.info({ notification: event, orderReference: payload.orderReference, userId: userId ?? null }, "order.notification");
  } catch (err) {
    // Notifications must never break order/payment flows.
    logger.error({ err, event, orderReference: payload.orderReference }, "notification.dispatch_failed");
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Notification provider timeout")), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
