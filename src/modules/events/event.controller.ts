import type { Request, Response } from "express";
import { eventSchema, pricingQuoteRequestSchema } from "@bijou/shared";
import { z } from "zod";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest } from "../../utils/errors.js";
import * as svc from "./event.service.js";
import { recordAudit } from "../audit/audit.service.js";

export const listPublicEvents = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.listPublicEvents();
  return ok(res, data);
});

export const listSignatureEvents = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.listSignatureEvents();
  return ok(res, data);
});

export const listPublicPopupEvents = asyncHandler(async (req: Request, res: Response) => {
  const path = typeof req.query.path === "string" ? req.query.path : "/";
  const data = await svc.listPublicPopupEvents(path);
  return ok(res, data);
});

export const quotePricing = asyncHandler(async (req: Request, res: Response) => {
  const parsed = pricingQuoteRequestSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid quote request", parsed.error.issues);
  const data = await svc.quotePricing(parsed.data.items);
  return ok(res, data);
});

export const adminListEvents = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.listEvents();
  return ok(res, data);
});

export const adminEventStats = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.getEventStats();
  return ok(res, data);
});

export const adminGetEvent = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.getEventById(String(req.params.id));
  return ok(res, data);
});

function normalizeEventBody(body: any) {
  const b = { ...(body || {}) };
  if (b.enabled === true && !b.status) b.status = "PUBLISHED";
  if (b.enabled === false && !b.status) b.status = "DRAFT";
  if (b.ctaUrl && !b.ctaHref) b.ctaHref = b.ctaUrl;
  return b;
}

export const adminCreateEvent = asyncHandler(async (req: Request, res: Response) => {
  const parsed = eventSchema.safeParse(normalizeEventBody(req.body));
  if (!parsed.success) throw badRequest("Invalid event", parsed.error.issues);
  const data = await svc.createEvent(parsed.data, req.authUser?.id);
  await recordAudit({ actor: req.authUser as any, action: "EVENT_CREATE", resourceType: "Event", resourceId: data.event.id, after: data.event as any });
  return ok(res, data, 201);
});

export const adminUpdateEvent = asyncHandler(async (req: Request, res: Response) => {
  const parsed = eventSchema.partial().safeParse(normalizeEventBody(req.body));
  if (!parsed.success) throw badRequest("Invalid event", parsed.error.issues);
  const before = await svc.getEventById(String(req.params.id)).catch(() => null);
  const data = await svc.updateEvent(String(req.params.id), parsed.data, req.authUser?.id);
  await recordAudit({ actor: req.authUser as any, action: "EVENT_UPDATE", resourceType: "Event", resourceId: data.event.id, before: (before as any)?.event, after: data.event as any });
  return ok(res, data);
});

export const adminDeleteEvent = asyncHandler(async (req: Request, res: Response) => {
  const before = await svc.getEventById(String(req.params.id)).catch(() => null);
  const data = await svc.deleteEvent(String(req.params.id));
  await recordAudit({ actor: req.authUser as any, action: "EVENT_DELETE", resourceType: "Event", resourceId: String(req.params.id), before: (before as any)?.event });
  return ok(res, data);
});

export const adminDuplicateEvent = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.duplicateEvent(String(req.params.id), req.authUser?.id);
  await recordAudit({ actor: req.authUser as any, action: "EVENT_DUPLICATE", resourceType: "Event", resourceId: data.event.id, after: data.event as any });
  return ok(res, data, 201);
});

const trackSchema = z.object({ unique: z.boolean().optional() });
export const trackEventImpression = asyncHandler(async (req: Request, res: Response) => {
  const parsed = trackSchema.safeParse(req.body ?? {});
  const unique = parsed.success ? !!parsed.data.unique : false;
  const data = await svc.trackEventImpression(String(req.params.id), unique);
  return ok(res, data);
});
export const trackEventDismissal = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.trackEventDismissal(String(req.params.id));
  return ok(res, data);
});
export const trackEventCtaClick = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.trackEventCtaClick(String(req.params.id));
  return ok(res, data);
});
