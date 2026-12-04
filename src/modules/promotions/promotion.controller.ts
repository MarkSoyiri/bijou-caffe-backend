import type { Request, Response } from "express";
import { promotionSchema, promotionValidateSchema } from "@bijou/shared";
import { asyncHandler } from "../../utils/async-handler.js";
import { badRequest } from "../../utils/errors.js";
import { ok } from "../../utils/response.js";
import { recordAudit } from "../audit/audit.service.js";
import * as svc from "./promotion.service.js";

export const adminListPromotions = asyncHandler(async (req: Request, res: Response) => {
  const { status, search, page, limit } = req.query as any;
  const data = await svc.adminListPromotions({ status, search, page: page ? Number(page) : 1, limit: limit ? Number(limit) : 20 });
  return ok(res, data);
});

export const adminGetPromotion = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.adminGetPromotion(String(req.params.id));
  return ok(res, data);
});

export const adminCreatePromotion = asyncHandler(async (req: Request, res: Response) => {
  const parsed = promotionSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid promotion payload", parsed.error.issues);
  const data = await svc.adminCreatePromotion(parsed.data, req.authUser?.id);
  await recordAudit({
    actor: req.authUser ? { id: req.authUser.id, role: req.authUser.role, email: req.authUser.email } : null,
    action: "PROMOTION_CREATED",
    resourceType: "PROMOTION",
    resourceId: data.promotion.id,
    after: data.promotion as any,
  });
  return ok(res, data, 201);
});

export const adminUpdatePromotion = asyncHandler(async (req: Request, res: Response) => {
  // Allow partial updates; service merges and validates.
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const data = await svc.adminUpdatePromotion(String(req.params.id), body, req.authUser?.id);
  await recordAudit({
    actor: req.authUser ? { id: req.authUser.id, role: req.authUser.role, email: req.authUser.email } : null,
    action: "PROMOTION_UPDATED",
    resourceType: "PROMOTION",
    resourceId: data.promotion.id,
    after: data.promotion as any,
  });
  return ok(res, data);
});

export const adminActivatePromotion = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.adminSetPromotionStatus(String(req.params.id), "activate", req.authUser?.id);
  await recordAudit({ actor: req.authUser ? { id: req.authUser.id, role: req.authUser.role, email: req.authUser.email } : null, action: "PROMOTION_ACTIVATED", resourceType: "PROMOTION", resourceId: data.promotion.id, after: data.promotion as any });
  return ok(res, data);
});

export const adminDeactivatePromotion = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.adminSetPromotionStatus(String(req.params.id), "deactivate", req.authUser?.id);
  await recordAudit({ actor: req.authUser ? { id: req.authUser.id, role: req.authUser.role, email: req.authUser.email } : null, action: "PROMOTION_DEACTIVATED", resourceType: "PROMOTION", resourceId: data.promotion.id, after: data.promotion as any });
  return ok(res, data);
});

export const adminArchivePromotion = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.adminSetPromotionStatus(String(req.params.id), "archive", req.authUser?.id);
  await recordAudit({ actor: req.authUser ? { id: req.authUser.id, role: req.authUser.role, email: req.authUser.email } : null, action: "PROMOTION_ARCHIVED", resourceType: "PROMOTION", resourceId: data.promotion.id, after: data.promotion as any });
  return ok(res, data);
});

export const adminListPromotionRedemptions = asyncHandler(async (req: Request, res: Response) => {
  const { page, limit } = req.query as any;
  const data = await svc.adminListPromotionRedemptions(String(req.params.id), { page: page ? Number(page) : 1, limit: limit ? Number(limit) : 20 });
  return ok(res, data);
});

export const adminPromotionAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.adminPromotionAnalytics(String(req.params.id));
  return ok(res, data);
});

export const validatePromotion = asyncHandler(async (req: Request, res: Response) => {
  const parsed = promotionValidateSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid promotion validation payload", parsed.error.issues);
  const userId = req.authUser?.id ?? null;
  const data = await svc.validatePromotionPublic({ ...parsed.data, userId });
  return ok(res, data);
});

export const listActivePromotions = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.listActivePublicPromotions();
  return ok(res, data);
});
