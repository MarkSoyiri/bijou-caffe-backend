import mongoose from "mongoose";
import { NOTIFICATION_CHANNELS, NOTIFICATION_DELIVERY_STATUSES, NOTIFICATION_TYPES, ROLES } from "@bijou/shared";
import { logger } from "../../config/logger.js";
import { getEnv } from "../../config/env.js";
import { NotificationModel } from "./notification.model.js";
import { getEmailProvider } from "./email.provider.js";
import { getSmsProvider } from "./sms.provider.js";
import { buildOrderConfirmationEmail, buildOrderStatusEmail, buildPaymentConfirmationEmail } from "./templates.js";
import { sendPushToUser } from "./push.service.js";
import { UserModel } from "../users/user.model.js";
import { OrderModel } from "../orders/order.model.js";
import { emitToUser } from "../../sockets/emitter.js";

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
      title: "Payment received",
      message: ({ orderReference, reason }) => reason === "AWAITING_ADMIN_CONFIRMATION"
        ? `Your payment for order ${orderReference} was successful. Your order is now awaiting confirmation from our team.`
        : `Your payment for order ${orderReference} was successful and your order is now confirmed. We're getting everything ready for you!`,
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
  actionUrl?: string | null;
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
      actionUrl: input.actionUrl ?? null,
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

async function emitNotificationSocket(userId: string, notification: any) {
  try {
    const unreadCount = await NotificationModel.countDocuments({ userId, channel: NOTIFICATION_CHANNELS.IN_APP, readAt: null });
    emitToUser(userId, "notification:new", {
      notification: {
        id: String(notification._id),
        type: notification.type,
        title: notification.title,
        message: notification.message,
        orderReference: notification.orderReference ?? null,
        orderId: notification.orderId ? String(notification.orderId) : null,
        actionUrl: notification.actionUrl ?? null,
        readAt: notification.readAt ?? null,
        createdAt: notification.createdAt,
      },
      unreadCount,
    });
    emitToUser(userId, "notification:unread_count", { unreadCount });
  } catch (err) {
    logger.warn({ err, userId }, "notification.socket_emit_failed");
  }
}

async function createInAppForUser(input: {
  userId: string;
  type: string;
  title: string;
  message: string;
  orderReference?: string | null;
  orderId?: string | null;
  actionUrl?: string | null;
  dedupeKey: string;
}) {
  const doc = await createDedupeRecord({
    userId: input.userId,
    type: input.type,
    title: input.title,
    message: input.message,
    orderReference: input.orderReference ?? null,
    orderId: input.orderId ?? null,
    actionUrl: input.actionUrl ?? null,
    channel: NOTIFICATION_CHANNELS.IN_APP,
    status: NOTIFICATION_DELIVERY_STATUSES.SENT,
    dedupeKey: input.dedupeKey,
  });
  if (doc) await emitNotificationSocket(input.userId, doc);
  return doc;
}

export async function notifyStaffRoles(input: {
  roles: string[];
  type: string;
  title: string;
  message: string;
  orderReference?: string | null;
  orderId?: string | null;
  actionUrl: string;
  dedupeDiscriminator: string;
  pushTag?: string;
}) {
  const users = await UserModel.find({ role: { $in: input.roles }, isActive: true }).select({ _id: 1 }).lean();
  for (const u of users) {
    const userId = String((u as any)._id);
    const inAppDedupe = `inapp:${input.type}:${input.dedupeDiscriminator}:${userId}`;
    const created = await createInAppForUser({
      userId,
      type: input.type,
      title: input.title,
      message: input.message,
      orderReference: input.orderReference ?? null,
      orderId: input.orderId ?? null,
      actionUrl: input.actionUrl,
      dedupeKey: inAppDedupe,
    });
    if (!created) continue; // deduped: do not push/sound again
    const pushDedupe = `push:${input.type}:${input.dedupeDiscriminator}:${userId}`;
    const pushRecord = await createDedupeRecord({
      userId,
      type: input.type,
      title: input.title,
      message: input.message,
      orderReference: input.orderReference ?? null,
      orderId: input.orderId ?? null,
      actionUrl: input.actionUrl,
      channel: NOTIFICATION_CHANNELS.PUSH,
      status: NOTIFICATION_DELIVERY_STATUSES.PENDING,
      dedupeKey: pushDedupe,
    });
    if (!pushRecord) continue;
    const r = await sendPushToUser(userId, {
      title: input.title,
      body: input.message,
      url: input.actionUrl,
      tag: input.pushTag || `bijou-${input.type}-${input.dedupeDiscriminator}-${userId}`,
      orderReference: input.orderReference ?? undefined,
      type: input.type,
    });
    const failureReason = r.sent > 0
      ? null
      : (r as any).reason === "not_configured"
        ? "Push not configured on server"
        : (r as any).reason === "no_active_subscriptions"
          ? "No active push subscription for recipient"
          : r.failed > 0
            ? "Push delivery failed"
            : "No active push subscription";
    await NotificationModel.updateOne(
      { _id: pushRecord._id },
      { $set: { status: r.sent > 0 ? NOTIFICATION_DELIVERY_STATUSES.SENT : (r.failed > 0 ? NOTIFICATION_DELIVERY_STATUSES.FAILED : NOTIFICATION_DELIVERY_STATUSES.SKIPPED), failureReason } }
    );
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

export async function notifyUser(input: {
  userId: string;
  type: string;
  title: string;
  message: string;
  orderReference?: string | null;
  orderId?: string | null;
  actionUrl: string;
  dedupeDiscriminator: string;
  pushTag?: string;
  sendPush?: boolean;
}) {
  const inAppDedupe = `inapp:${input.type}:${input.dedupeDiscriminator}:${input.userId}`;
  const created = await createInAppForUser({
    userId: input.userId,
    type: input.type,
    title: input.title,
    message: input.message,
    orderReference: input.orderReference ?? null,
    orderId: input.orderId ?? null,
    actionUrl: input.actionUrl,
    dedupeKey: inAppDedupe,
  });
  if (!created || input.sendPush === false) return created;
  const pushDedupe = `push:${input.type}:${input.dedupeDiscriminator}:${input.userId}`;
  const pushRecord = await createDedupeRecord({
    userId: input.userId,
    type: input.type,
    title: input.title,
    message: input.message,
    orderReference: input.orderReference ?? null,
    orderId: input.orderId ?? null,
    actionUrl: input.actionUrl,
    channel: NOTIFICATION_CHANNELS.PUSH,
    status: NOTIFICATION_DELIVERY_STATUSES.PENDING,
    dedupeKey: pushDedupe,
  });
  if (!pushRecord) return created;
  const r = await sendPushToUser(input.userId, {
    title: input.title,
    body: input.message,
    url: input.actionUrl,
    tag: input.pushTag || `bijou-${input.type}-${input.dedupeDiscriminator}-${input.userId}`,
    orderReference: input.orderReference ?? undefined,
    type: input.type,
  });
  const failureReason = r.sent > 0
    ? null
    : (r as any).reason === "not_configured"
      ? "Push not configured on server"
      : (r as any).reason === "no_active_subscriptions"
        ? "No active push subscription for recipient"
        : r.failed > 0
          ? "Push delivery failed"
          : "No active push subscription";
  await NotificationModel.updateOne(
    { _id: pushRecord._id },
    { $set: { status: r.sent > 0 ? NOTIFICATION_DELIVERY_STATUSES.SENT : (r.failed > 0 ? NOTIFICATION_DELIVERY_STATUSES.FAILED : NOTIFICATION_DELIVERY_STATUSES.SKIPPED), failureReason } }
  );
  return created;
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
      const inApp = await createInAppForUser({
        userId,
        type: config.type,
        title: config.title,
        message,
        orderReference: payload.orderReference,
        orderId,
        actionUrl: `/tracking/${encodeURIComponent(payload.orderReference)}`,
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
        actionUrl: `/tracking/${encodeURIComponent(payload.orderReference)}`,
        channel: "PUSH" as any,
        status: NOTIFICATION_DELIVERY_STATUSES.PENDING,
        dedupeKey: pushDedupe,
      });
      if (pushRecord) {
        const r = await sendPushToUser(userId, { title: config.title, body: message, url: pushUrl, tag: pushTag, orderReference: payload.orderReference, type: config.type });
        const failureReason = r.sent > 0
          ? null
          : (r as any).reason === "not_configured"
            ? "Push not configured on server"
            : (r as any).reason === "no_active_subscriptions"
              ? "No active push subscription for recipient"
              : r.failed > 0
                ? "Push delivery failed"
                : "No active push subscription";
        await NotificationModel.updateOne(
          { _id: pushRecord._id },
          { $set: { status: r.sent > 0 ? NOTIFICATION_DELIVERY_STATUSES.SENT : (r.failed > 0 ? NOTIFICATION_DELIVERY_STATUSES.FAILED : NOTIFICATION_DELIVERY_STATUSES.SKIPPED), failureReason } }
        );
      }
    }

    // Staff in-app + push notifications (per user, deduped, real-time via socket).
    const adminOrderUrl = payload.orderReference ? `/admin/orders?ref=${encodeURIComponent(payload.orderReference)}` : "/admin/orders";
    const kitchenUrl = payload.orderReference ? `/admin/kitchen?ref=${encodeURIComponent(payload.orderReference)}` : "/admin/kitchen";

    if (event === "ORDER_RECEIVED") {
      await notifyStaffRoles({
        roles: [ROLES.ADMIN, ROLES.MANAGER],
        type: config.type,
        title: "New order received",
        message: `Order ${payload.orderReference} was received and is awaiting payment/confirmation.`,
        orderReference: payload.orderReference,
        orderId,
        actionUrl: adminOrderUrl,
        dedupeDiscriminator,
        pushTag: `${pushTag}:admin`,
      });
      // IMPORTANT: do NOT notify kitchen as "ready for preparation" before admin confirms/dispatches.
    }

    if (event === "PAYMENT_SUCCESSFUL") {
      await notifyStaffRoles({
        roles: [ROLES.ADMIN, ROLES.MANAGER],
        type: config.type,
        title: "Payment confirmed",
        message: `Order ${payload.orderReference} payment was confirmed. Review and confirm it for kitchen preparation.`,
        orderReference: payload.orderReference,
        orderId,
        actionUrl: adminOrderUrl,
        dedupeDiscriminator,
        pushTag: `${pushTag}:paid-admin`,
      });
    }

    if (event === "ORDER_CONFIRMED") {
      // Confirmed and dispatched to kitchen - this is the kitchen "new order" trigger.
      const autoConfirmed = payload.reason === "AUTO_CONFIRMED_PAYSTACK";
      await notifyStaffRoles({
        roles: [ROLES.KITCHEN_STAFF, ROLES.ADMIN, ROLES.MANAGER],
        type: NOTIFICATION_TYPES.KITCHEN_ORDER_NEW,
        title: "New Order Received",
        message: autoConfirmed
          ? `Order ${payload.orderReference} was automatically confirmed after Paystack verification and is ready for kitchen preparation.`
          : `Order ${payload.orderReference} has been confirmed by Admin and is ready for kitchen preparation.`,
        orderReference: payload.orderReference,
        orderId,
        actionUrl: kitchenUrl,
        dedupeDiscriminator: `${orderId}:kitchen-confirmed`,
        pushTag: `bijou-kitchen-new-${payload.orderReference}`,
      });
    }

    if (event === "ORDER_PREPARING" || event === "READY_FOR_PICKUP" || event === "OUT_FOR_DELIVERY" || event === "ORDER_DELIVERED") {
      await notifyStaffRoles({
        roles: [ROLES.ADMIN, ROLES.MANAGER],
        type: config.type,
        title: config.title,
        message: `Order ${payload.orderReference}: ${config.title}.`,
        orderReference: payload.orderReference,
        orderId,
        actionUrl: adminOrderUrl,
        dedupeDiscriminator,
        pushTag: `${pushTag}:staff`,
      });
    }

    if (event === "PAYMENT_FAILED" || event === "ORDER_CANCELLED" || event === "DELIVERY_FAILED") {
      await notifyStaffRoles({
        roles: [ROLES.ADMIN, ROLES.MANAGER],
        type: config.type,
        title: event === "PAYMENT_FAILED" ? "Payment failed" : event === "ORDER_CANCELLED" ? "Order cancelled" : "Delivery failed",
        message: `Order ${payload.orderReference}: ${event === "PAYMENT_FAILED" ? "payment failed or was not completed." : event === "ORDER_CANCELLED" ? "order was cancelled." : "delivery failed."}`,
        orderReference: payload.orderReference,
        orderId,
        actionUrl: adminOrderUrl,
        dedupeDiscriminator,
        pushTag: `${pushTag}:staff-alert`,
      });
    }

    if (event === "ORDER_CANCELLED" || event === "DELIVERY_FAILED") {
      await notifyStaffRoles({
        roles: [ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF],
        type: config.type,
        title: event === "ORDER_CANCELLED" ? "Order cancelled" : "Delivery failed",
        message: `Order ${payload.orderReference}: ${message}`,
        orderReference: payload.orderReference,
        orderId,
        actionUrl: adminOrderUrl,
        dedupeDiscriminator,
        pushTag: `${pushTag}:alert`,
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
