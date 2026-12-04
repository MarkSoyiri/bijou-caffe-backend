import type { Request, Response } from "express";
import { categorySchema } from "@bijou/shared";
import { asyncHandler } from "../../utils/async-handler.js";
import { badRequest } from "../../utils/errors.js";
import { ok } from "../../utils/response.js";
import * as svc from "./category.service.js";
import { recordAudit } from "../audit/audit.service.js";

export const adminList = asyncHandler(async (_req: Request, res: Response) => ok(res, await svc.adminListCategories()));

export const adminCreate = asyncHandler(async (req: Request, res: Response) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid category payload", parsed.error.issues);
  const data = await svc.adminCreateCategory(parsed.data);
  await recordAudit({ actor: req.authUser as any, action: "CATEGORY_CREATE", resourceType: "Category", resourceId: data.category.id, after: data.category as any });
  return ok(res, data, 201);
});

export const adminUpdate = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id || "");
  if (!id) throw badRequest("Category id required");
  const parsed = categorySchema.partial().safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid category payload", parsed.error.issues);
  const data = await svc.adminUpdateCategory(id, parsed.data);
  await recordAudit({ actor: req.authUser as any, action: "CATEGORY_UPDATE", resourceType: "Category", resourceId: id, after: data.category as any });
  return ok(res, data);
});

export const adminArchive = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id || "");
  if (!id) throw badRequest("Category id required");
  const data = await svc.adminArchiveCategory(id);
  await recordAudit({ actor: req.authUser as any, action: "CATEGORY_ARCHIVE", resourceType: "Category", resourceId: id, after: data.category as any });
  return ok(res, data);
});
