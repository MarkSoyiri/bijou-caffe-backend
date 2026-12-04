import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest, unauthorized } from "../../utils/errors.js";
import * as svc from "./rider.service.js";

export const register = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.registerRider(req.body ?? {});
  return ok(res, data, 201);
});

export const me = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const data = await svc.getMyRiderProfile(req.authUser.id);
  return ok(res, data);
});

export const updateAvailability = asyncHandler(async (req: Request, res: Response) => {
  if (!req.authUser) throw unauthorized();
  const availability = String(req.body?.availability || "");
  if (!availability) throw badRequest("availability is required");
  const data = await svc.updateAvailability(req.authUser.id, availability);
  return ok(res, data);
});

export const adminList = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.adminListRiders();
  return ok(res, data);
});

export const adminUpdate = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id || "");
  if (!id) throw badRequest("Rider id required");
  const data = await svc.adminUpdateRider(id, req.body ?? {});
  return ok(res, data);
});