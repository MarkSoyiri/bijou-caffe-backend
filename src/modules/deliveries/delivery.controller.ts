import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest, unauthorized } from "../../utils/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import * as svc from "./delivery.service.js";
// socket emits handled in service

export const adminList = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.adminListDeliveries();
  return ok(res, data);
});

export const adminAssign = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const deliveryId = String(req.params.id || "");
  const riderId = String(req.body?.riderId || "");
  if (!deliveryId || !riderId) throw badRequest("deliveryId and riderId are required");
  const data = await svc.assignDeliveryToRider(deliveryId, riderId, { id: req.authUser.id, role: req.authUser.role }, false);
  await recordAudit({ actor: req.authUser as any, action: "DELIVERY_ASSIGNED", resourceType: "Delivery", resourceId: deliveryId, after: data as any });
  return ok(res, data);
});

export const adminAutoAssign = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const deliveryId = String(req.params.id || "");
  const data = await svc.autoAssignDelivery(deliveryId, { id: req.authUser.id, role: req.authUser.role });
  await recordAudit({ actor: req.authUser as any, action: "DELIVERY_AUTO_ASSIGNED", resourceType: "Delivery", resourceId: deliveryId, after: data as any });
  return ok(res, data);
});

export const adminUnassign = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const deliveryId = String(req.params.id || "");
  const data = await svc.unassignDelivery(deliveryId, { id: req.authUser.id, role: req.authUser.role }, req.body?.reason);
  await recordAudit({ actor: req.authUser as any, action: "DELIVERY_UNASSIGNED", resourceType: "Delivery", resourceId: deliveryId, reason: req.body?.reason || null, after: data as any });
  return ok(res, data);
});

export const riderList = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const data = await svc.getRiderDeliveries(req.authUser.id);
  return ok(res, data);
});

export const riderAccept = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const data = await svc.riderAcceptDelivery(String(req.params.id), req.authUser.id);
  return ok(res, data);
});

export const riderReject = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const data = await svc.riderRejectDelivery(String(req.params.id), req.authUser.id, req.body?.reason);
  return ok(res, data);
});

export const riderUpdateStatus = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const status = String(req.body?.status || "");
  if (!status) throw badRequest("status is required");
  const data = await svc.riderUpdateDeliveryStatus(String(req.params.id), req.authUser.id, status as any, req.body ?? {});
  return ok(res, data);
});

export const riderLocation = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  const data = await svc.updateRiderLocation(req.authUser.id, lat, lng);
  return ok(res, data);
});export const adminDispatch = asyncHandler(async (req: Request, res: Response) => {
  const q = req.query as any;
  const data = await svc.adminDispatchBoard({
    status: q.status, riderId: q.riderId, from: q.from, to: q.to, assignmentStatus: q.assignmentStatus,
    search: q.search, page: q.page ? Number(q.page) : 1, limit: q.limit ? Number(q.limit) : 20,
  });
  return ok(res, data);
});

export const adminGet = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.adminGetDelivery(String(req.params.id));
  return ok(res, data);
});

export const adminIntervene = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const action = String(req.body?.action || "");
  const data = await svc.adminInterveneDelivery(String(req.params.id), action, { id: req.authUser.id, role: req.authUser.role }, req.body || {});
  await recordAudit({ actor: req.authUser as any, action: `DELIVERY_${action.toUpperCase()}`, resourceType: "Delivery", resourceId: String(req.params.id), reason: req.body?.reason || null, after: data as any });
  return ok(res, data);
});
