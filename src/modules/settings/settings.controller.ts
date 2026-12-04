import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import * as svc from "./settings.service.js";
import { recordAudit } from "../audit/audit.service.js";

export const getSettings = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.getSettings();
  return ok(res, data);
});

export const getPublicSettings = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.getPublicSettings();
  return ok(res, data);
});

export const updateSettings = asyncHandler(async (req: Request, res: Response) => {
  const before = await svc.getSettings();
  const data = await svc.updateSettings(req.body ?? {});
  await recordAudit({ actor: req.authUser as any, action: "SETTINGS_UPDATE", resourceType: "BusinessSettings", resourceId: "default", before: before.settings as any, after: data.settings as any });
  return ok(res, data);
});