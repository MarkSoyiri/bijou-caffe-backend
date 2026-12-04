import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler.js";
import { badRequest } from "../../utils/errors.js";
import { ok } from "../../utils/response.js";
import { recordAudit } from "../audit/audit.service.js";
import { storeLocalFile } from "./media.service.js";

function actor(req: Request) {
  const u = req.authUser as any;
  return u ? { id: u.sub || u.id, role: u.role, email: u.email } : null;
}

export const uploadMedia = asyncHandler(async (req: Request, res: Response) => {
  const file = (req as any).file as { buffer: Buffer; mimetype: string; originalname: string; size: number } | undefined;
  if (!file) throw badRequest("No file uploaded");
  const base = `${req.protocol}://${req.get("host")}`;
  const stored = await storeLocalFile(file, base);
  await recordAudit({
    actor: actor(req),
    action: "MEDIA_UPLOAD",
    resourceType: "Media",
    resourceId: stored.filename,
    after: { url: stored.url, mimeType: stored.mimeType, size: stored.size, kind: stored.kind } as any,
  });
  return ok(res, { media: stored }, 201);
});
