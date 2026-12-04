import { Router } from "express";
import { ROLES } from "@bijou/shared";
import { requireRoles } from "../../middleware/authorize.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { AuditLogModel } from "./audit.model.js";

export const adminAuditRouter = Router();

adminAuditRouter.get("/", requireRoles(ROLES.ADMIN), asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const action = typeof req.query.action === "string" && req.query.action.trim() ? req.query.action.trim() : undefined;
  const resourceType = typeof req.query.resourceType === "string" && req.query.resourceType.trim() ? req.query.resourceType.trim() : undefined;
  const resourceId = typeof req.query.resourceId === "string" && req.query.resourceId.trim() ? req.query.resourceId.trim() : undefined;
  const actor = typeof req.query.actor === "string" && req.query.actor.trim() ? req.query.actor.trim() : undefined;
  const from = typeof req.query.from === "string" && req.query.from ? new Date(req.query.from) : undefined;
  const to = typeof req.query.to === "string" && req.query.to ? new Date(req.query.to) : undefined;

  const filter: any = {};
  if (action) filter.action = action;
  if (resourceType) filter.resourceType = resourceType;
  if (resourceId) filter.resourceId = resourceId;
  if (actor) {
    filter.$or = [
      { actorEmail: { $regex: actor, $options: "i" } },
      { actorId: { $regex: actor, $options: "i" } },
      { actorRole: { $regex: actor, $options: "i" } },
    ];
  }
  if (from || to) {
    filter.createdAt = {};
    if (from && !Number.isNaN(from.getTime())) filter.createdAt.$gte = from;
    if (to && !Number.isNaN(to.getTime())) filter.createdAt.$lte = to;
    if (Object.keys(filter.createdAt).length === 0) delete filter.createdAt;
  }

  const [items, total] = await Promise.all([
    AuditLogModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AuditLogModel.countDocuments(filter),
  ]);
  return ok(res, { logs: items.map((d: any) => ({ ...d, id: String(d._id) })), total, page, limit });
}));
