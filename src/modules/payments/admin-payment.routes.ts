import { Router } from "express";
import { z } from "zod";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest, conflict, notFound } from "../../utils/errors.js";
import { OrderModel } from "../orders/order.model.js";
import { createRefund } from "./paystack.service.js";
import { recordAudit } from "../audit/audit.service.js";

export const adminPaymentRouter = Router();

adminPaymentRouter.get("/", requirePermission(PERMISSIONS.ADMIN_FINANCIAL_READ), asyncHandler(async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const filter: any = {};
  if (status) filter["payment.status"] = status;
  const [orders, total] = await Promise.all([
    OrderModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    OrderModel.countDocuments(filter),
  ]);
  return ok(res, {
    payments: orders.map((o: any) => ({
      reference: o.payment?.reference,
      orderReference: o.reference,
      customer: o.customer,
      method: o.payment?.method ?? null,
      channel: o.payment?.channel ?? null,
      amountPesewas: o.payment?.amountPesewas ?? o.totalPesewas,
      currency: o.payment?.currency ?? "GHS",
      status: o.payment?.status,
      paidAt: o.payment?.paidAt ?? null,
      refunds: o.payment?.refunds ?? [],
      createdAt: o.createdAt,
    })),
    total, page, limit,
  });
}));

const refundSchema = z.object({ reason: z.string().trim().min(2).max(500), amountPesewas: z.number().int().positive().optional() });

adminPaymentRouter.post("/:orderReference/refund", requirePermission(PERMISSIONS.ADMIN_FINANCIAL_MANAGE), asyncHandler(async (req, res) => {
  const orderReference = String(req.params.orderReference || "");
  const parsed = refundSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid refund payload", parsed.error.issues);
  const order = await OrderModel.findOne({ reference: orderReference });
  if (!order) throw notFound("Order not found");
  if (order.payment.status !== "SUCCESS") throw conflict("Only successful payments can be refunded");
  const tx = order.payment.paystackTransactionId || order.payment.reference;
  if (!tx) throw conflict("Missing Paystack transaction reference");
  const existing = (order.payment.refunds || []).find((r: any) => ["pending", "success", "processed"].includes(String(r.status).toLowerCase()));
  if (existing) throw conflict("A refund has already been initiated or completed for this payment");
  const amount = parsed.data.amountPesewas ?? order.payment.amountPesewas;
  if (amount > order.payment.amountPesewas) throw badRequest("Refund amount exceeds payment amount");

  const result = await createRefund({ transaction: tx, amount, merchantNote: parsed.data.reason, customerNote: parsed.data.reason });
  const refundStatus = String((result.refund as any)?.status || (result.status ? "pending" : "failed")).toLowerCase();
  const okStatus = ["success", "processed", "pending"].includes(refundStatus);
  if (!okStatus) throw badRequest("Paystack refund was not accepted", result);

  order.payment.refunds = [...(order.payment.refunds || []), {
    refundId: (result.refund as any)?.id ? String((result.refund as any).id) : null,
    amountPesewas: amount,
    reason: parsed.data.reason,
    status: refundStatus,
    gatewayResponse: result.refund ?? result,
    createdAt: new Date(),
    createdBy: req.authUser?.id as any,
  } as any];
  await order.save();
  await recordAudit({ actor: req.authUser as any, action: "PAYMENT_REFUND_INITIATED", resourceType: "Order", resourceId: order.reference, reason: parsed.data.reason, after: { refundStatus, amountPesewas: amount } as any });
  return ok(res, { refund: order.payment.refunds[order.payment.refunds.length - 1], status: refundStatus });
}));