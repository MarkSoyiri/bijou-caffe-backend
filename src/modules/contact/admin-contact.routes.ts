import { Router } from "express";
import { z } from "zod";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest, notFound } from "../../utils/errors.js";
import { ContactMessageModel, CONTACT_MESSAGE_STATUSES } from "./contact.model.js";

export const adminContactRouter = Router();

adminContactRouter.get("/", requirePermission(PERMISSIONS.ADMIN_CUSTOMERS_READ), asyncHandler(async (req, res) => {
  const q = req.query as any;
  const page = Math.max(1, Number(q.page || 1));
  const limit = Math.min(100, Math.max(1, Number(q.limit || 20)));
  const skip = (page - 1) * limit;
  const filter: any = {};
  if (q.status && CONTACT_MESSAGE_STATUSES.includes(q.status)) filter.status = q.status;
  if (q.search) {
    const s = String(q.search).trim();
    filter.$or = [
      { fullName: { $regex: s, $options: "i" } },
      { email: { $regex: s, $options: "i" } },
      { subject: { $regex: s, $options: "i" } },
      { message: { $regex: s, $options: "i" } },
    ];
  }
  const [items, total] = await Promise.all([
    ContactMessageModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ContactMessageModel.countDocuments(filter),
  ]);
  return ok(res, { messages: items.map((m: any) => ({ ...m, id: String(m._id) })), total, page, limit });
}));

adminContactRouter.patch("/:id", requirePermission(PERMISSIONS.ADMIN_CUSTOMERS_MANAGE), asyncHandler(async (req, res) => {
  const schema = z.object({ status: z.enum(CONTACT_MESSAGE_STATUSES) });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) throw badRequest("Invalid status", parsed.error.issues);
  const doc = await ContactMessageModel.findByIdAndUpdate(req.params.id, { $set: { status: parsed.data.status } }, { new: true }).lean();
  if (!doc) throw notFound("Contact message not found");
  return ok(res, { message: { ...doc, id: String((doc as any)._id) } });
}));
