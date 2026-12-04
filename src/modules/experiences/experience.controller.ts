import type { Request, Response } from "express";
import { experienceSchema, experienceReorderSchema, signatureDishOrderSchema } from "@bijou/shared";
import { asyncHandler } from "../../utils/async-handler.js";
import { badRequest } from "../../utils/errors.js";
import { ok } from "../../utils/response.js";
import { recordAudit } from "../audit/audit.service.js";
import * as svc from "./experience.service.js";

function actor(req: Request) {
  const u = req.authUser as any;
  return u ? { id: u.sub || u.id, role: u.role, email: u.email } : null;
}

export const listPublicExperiences = asyncHandler(async (_req: Request, res: Response) => {
  return ok(res, await svc.listPublicExperiences());
});

export const getPublicExperienceBySlug = asyncHandler(async (req: Request, res: Response) => {
  return ok(res, await svc.getPublicExperienceBySlug(String(req.params.slug)));
});

export const adminListExperiences = asyncHandler(async (_req: Request, res: Response) => {
  return ok(res, await svc.adminListExperiences());
});

export const adminGetExperience = asyncHandler(async (req: Request, res: Response) => {
  return ok(res, await svc.adminGetExperience(String(req.params.id)));
});

export const adminCreateExperience = asyncHandler(async (req: Request, res: Response) => {
  const parsed = experienceSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid experience payload", parsed.error.issues);
  const data = await svc.createExperience(parsed.data);
  await recordAudit({
    actor: actor(req),
    action: "EXPERIENCE_CREATE",
    resourceType: "Experience",
    resourceId: data.experience.id,
    after: data.experience as any,
  });
  return ok(res, data, 201);
});

export const adminUpdateExperience = asyncHandler(async (req: Request, res: Response) => {
  const parsed = experienceSchema.partial().safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid experience payload", parsed.error.issues);
  const before = await svc.adminGetExperience(String(req.params.id));
  const data = await svc.updateExperience(String(req.params.id), parsed.data);
  await recordAudit({
    actor: actor(req),
    action: "EXPERIENCE_UPDATE",
    resourceType: "Experience",
    resourceId: data.experience.id,
    before: before.experience as any,
    after: data.experience as any,
  });
  return ok(res, data);
});

export const adminPublishExperience = asyncHandler(async (req: Request, res: Response) => {
  const before = await svc.adminGetExperience(String(req.params.id));
  const data = await svc.setExperiencePublished(String(req.params.id), true);
  await recordAudit({
    actor: actor(req),
    action: "EXPERIENCE_PUBLISH",
    resourceType: "Experience",
    resourceId: data.experience.id,
    before: { published: before.experience.published } as any,
    after: { published: true } as any,
  });
  return ok(res, data);
});

export const adminUnpublishExperience = asyncHandler(async (req: Request, res: Response) => {
  const before = await svc.adminGetExperience(String(req.params.id));
  const data = await svc.setExperiencePublished(String(req.params.id), false);
  await recordAudit({
    actor: actor(req),
    action: "EXPERIENCE_UNPUBLISH",
    resourceType: "Experience",
    resourceId: data.experience.id,
    before: { published: before.experience.published } as any,
    after: { published: false } as any,
  });
  return ok(res, data);
});

export const adminArchiveExperience = asyncHandler(async (req: Request, res: Response) => {
  const before = await svc.adminGetExperience(String(req.params.id));
  const data = await svc.archiveExperience(String(req.params.id));
  await recordAudit({
    actor: actor(req),
    action: "EXPERIENCE_ARCHIVE",
    resourceType: "Experience",
    resourceId: data.experience.id,
    before: before.experience as any,
    after: data.experience as any,
  });
  return ok(res, data);
});

export const adminReorderExperiences = asyncHandler(async (req: Request, res: Response) => {
  const parsed = experienceReorderSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid reorder payload", parsed.error.issues);
  const data = await svc.reorderExperiences(parsed.data.items);
  await recordAudit({
    actor: actor(req),
    action: "EXPERIENCE_REORDER",
    resourceType: "Experience",
    metadata: { items: parsed.data.items } as any,
  });
  return ok(res, data);
});

export const adminReorderSignatureDishes = asyncHandler(async (req: Request, res: Response) => {
  const parsed = signatureDishOrderSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid signature dish order payload", parsed.error.issues);
  const data = await svc.setSignatureDishOrder(parsed.data.items);
  await recordAudit({
    actor: actor(req),
    action: "SIGNATURE_DISHES_REORDER",
    resourceType: "Product",
    metadata: { items: parsed.data.items } as any,
  });
  return ok(res, data);
});
