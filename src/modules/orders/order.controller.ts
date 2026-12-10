import type { Request, Response } from "express";
import {
  adminOrderQuerySchema,
  createCheckoutSchema,
  retryPaymentSchema,
  updateOrderStatusSchema,
  verifyPaymentQuerySchema,
} from "@bijou/shared";
import { asyncHandler } from "../../utils/async-handler.js";
import { badRequest, unauthorized } from "../../utils/errors.js";
import { ok } from "../../utils/response.js";
import * as svc from "./order.service.js";
import { verifyWebhookSignature } from "../payments/paystack.service.js";
import { recordAudit } from "../audit/audit.service.js";

/**
 * Remove customer PII from a payment-verification response. The caller only
 * needs the reference, status, totals and items to render the confirmation;
 * name, phone, email, address and internal notes stay private unless the
 * caller is the authenticated owner of the order.
 */
function sanitizeVerifiedOrder(order: any, canViewFull: boolean) {
  if (canViewFull) return order;
  return {
    ...order,
    customer: { fullName: "Customer", phone: "", email: null },
    delivery: order.delivery
      ? {
          address: "",
          region: order.delivery.region ?? null,
          city: order.delivery.city ?? null,
          area: order.delivery.area ?? null,
          landmark: null,
          instructions: null,
          mapLocation: null,
        }
      : null,
    internalNotes: null,
    internalNotesUpdatedAt: null,
    internalNotesUpdatedBy: null,
    internalNotesUpdatedByName: null,
    payment: { ...order.payment, attempts: [], refunds: [] },
  };
}

export const createCheckout = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const parsed = createCheckoutSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid checkout payload", parsed.error.issues);
  const data = await svc.createCheckout(parsed.data, req.authUser.id);
  return ok(res, data, 201);
});

export const verifyPayment = asyncHandler(async (req: Request, res: Response) => {
  const parsed = verifyPaymentQuerySchema.safeParse(req.query);
  if (!parsed.success) throw badRequest("Invalid payment reference", parsed.error.issues);
  const data = await svc.applyPaymentVerification(parsed.data.reference);
  // Payment verification is reachable without a session (the cookie can expire
  // during the Paystack redirect). The payer may see their order status and
  // amounts, but full customer PII is only returned to the authenticated owner.
  const isOwner = !!req.authUser && data.order.userId === req.authUser.id;
  return ok(res, { ...data, order: sanitizeVerifiedOrder(data.order, isOwner) });
});

export const retryPayment = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const reference = String(req.params.reference || "");
  if (!reference) throw badRequest("Order reference is required");
  const parsed = retryPaymentSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw badRequest("Invalid retry request", parsed.error.issues);
  const data = await svc.retryOrderPayment(reference, {
    userId: req.authUser.id,
  });
  return ok(res, data);
});

export const cancelMyUnpaidOrder = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const reference = String(req.params.reference || "");
  if (!reference) throw badRequest("Order reference is required");
  const data = await svc.cancelUnpaidOrder(reference, { userId: req.authUser.id });
  return ok(res, data);
});

export const paystackWebhook = asyncHandler(async (req: Request, res: Response) => {
  const signature = req.headers["x-paystack-signature"];
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body
    : Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}));

  const valid = verifyWebhookSignature(rawBody, typeof signature === "string" ? signature : undefined);
  if (!valid) {
    return res.status(400).json({ ok: false, error: { code: "INVALID_SIGNATURE", message: "Invalid webhook signature" } });
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return res.status(400).json({ ok: false, error: { code: "INVALID_PAYLOAD", message: "Invalid webhook payload" } });
  }

  const result = await svc.handlePaystackWebhook(payload);
  return res.status(200).json({ received: true, ...(result || {}) });
});

export const getMyOrders = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const data = await svc.getMyOrders(req.authUser.id);
  return ok(res, data);
});

function stripDeliveryLocation<T extends { order?: any }>(data: T): T {
  if (data?.order?.delivery?.mapLocation) {
    data.order = { ...data.order, delivery: { ...data.order.delivery, mapLocation: null } };
  }
  return data;
}

export const getOrderByReference = asyncHandler(async (req: Request, res: Response) => {
  const reference = String(req.params.reference || "");
  if (!reference) throw badRequest("Order reference is required");
  const data = await svc.getOrderByReference(reference);
  // Only owner or privileged roles can fetch full order here
  const user = req.authUser;
  if (user) {
    const isOwner = data.order.userId === user.id;
    const isPrivileged = ["ADMIN", "MANAGER", "KITCHEN_STAFF"].includes(user.role);
    if (isOwner || isPrivileged) {
      if (user.role === "KITCHEN_STAFF") return ok(res, stripDeliveryLocation(data));
      return ok(res, data);
    }
  }
  // For non-owner, return tracking-safe data
  const tracking = await svc.getOrderTracking(reference, user ? { id: user.id, role: user.role } : null);
  return ok(res, { tracking: tracking.tracking, canViewFull: false });
});

export const getTracking = asyncHandler(async (req: Request, res: Response) => {
  const reference = String(req.params.reference || "");
  if (!reference) throw badRequest("Order reference is required");
  const user = req.authUser ? { id: req.authUser.id, role: req.authUser.role } : null;
  const guestPhone = typeof req.query.phone === "string" ? req.query.phone : undefined;
  const data = await svc.getOrderTracking(reference, user, guestPhone);
  if (user?.role === "KITCHEN_STAFF") return ok(res, stripDeliveryLocation(data as any));
  return ok(res, data);
});

export const adminListOrders = asyncHandler(async (req: Request, res: Response) => {
  const parsed = adminOrderQuerySchema.safeParse(req.query);
  if (!parsed.success) throw badRequest("Invalid query", parsed.error.issues);
  const data = await svc.adminListOrders(parsed.data);
  return ok(res, data);
});

export const adminGetOrder = asyncHandler(async (req: Request, res: Response) => {
  const reference = String(req.params.reference || "");
  if (!reference) throw badRequest("Order reference is required");
  const data = await svc.adminGetOrder(reference);
  return ok(res, data);
});

export const adminUpdateOrderStatus = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const reference = String(req.params.reference || "");
  if (!reference) throw badRequest("Order reference is required");
  const parsed = updateOrderStatusSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid status update", parsed.error.issues);
  const data = await svc.updateOrderStatus(reference, parsed.data.status as any, { id: req.authUser.id, role: req.authUser.role }, parsed.data.note);
  await recordAudit({ actor: req.authUser as any, action: "ORDER_STATUS_UPDATE", resourceType: "Order", resourceId: reference, reason: parsed.data.note || null, after: { status: parsed.data.status } as any });
  return ok(res, data);
});

export const adminUpdateOrderNotes = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const reference = String(req.params.reference || "");
  if (!reference) throw badRequest("Order reference is required");
  const internalNotes = typeof req.body?.internalNotes === "string" ? req.body.internalNotes : req.body?.internalNotes === null ? null : undefined;
  if (internalNotes === undefined) throw badRequest("internalNotes must be a string or null");
  const data = await svc.adminUpdateOrderNotes(reference, internalNotes, req.authUser as any);
  await recordAudit({ actor: req.authUser as any, action: "ORDER_NOTES_UPDATE", resourceType: "Order", resourceId: reference, after: { internalNotes } as any });
  return ok(res, data);
});

export const kitchenUpdateOrderStatus = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const reference = String(req.params.reference || "");
  if (!reference) throw badRequest("Order reference is required");
  const parsed = updateOrderStatusSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid status update", parsed.error.issues);
  const data = await svc.kitchenUpdateOrderStatus(reference, parsed.data.status as any, { id: req.authUser.id, role: req.authUser.role }, parsed.data.note);
  return ok(res, data);
});

export const kitchenListOrders = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.kitchenListOrders();
  return ok(res, data);
});

export const adminDashboardStats = asyncHandler(async (req: Request, res: Response) => {
  const from = typeof req.query.from === "string" ? req.query.from : undefined;
  const to = typeof req.query.to === "string" ? req.query.to : undefined;
  const data = await svc.getAdminDashboardStats(from, to);
  return ok(res, data);
});

export const reconcileStalePayments = asyncHandler(async (req: Request, res: Response) => {
  const olderThanMinutes = typeof req.body?.olderThanMinutes === "number" ? req.body.olderThanMinutes : undefined;
  const limit = typeof req.body?.limit === "number" ? req.body.limit : undefined;
  const data = await svc.reconcileStalePendingPayments({ olderThanMinutes, limit });
  const expiry = await svc.expireStaleUnpaidOrders({ olderThanMinutes, limit });
  return ok(res, { ...data, expiry });
});
