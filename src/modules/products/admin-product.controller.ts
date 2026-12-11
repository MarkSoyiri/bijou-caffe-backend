import type { Request, Response } from "express";
import { productSchema } from "@bijou/shared";
import { asyncHandler } from "../../utils/async-handler.js";
import { badRequest } from "../../utils/errors.js";
import { ok } from "../../utils/response.js";
import * as svc from "./product.service.js";
import { recordAudit } from "../audit/audit.service.js";

export const adminListProducts = asyncHandler(async (_req: Request, res: Response) => {
  const data = await svc.adminListProducts();
  return ok(res, data);
});

export const adminCreateProduct = asyncHandler(async (req: Request, res: Response) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid product payload", parsed.error.issues);
  const data = await svc.adminCreateProduct(parsed.data);
  await recordAudit({ actor: req.authUser as any, action: "PRODUCT_CREATE", resourceType: "Product", resourceId: data.product.id, after: data.product as any });
  return ok(res, data, 201);
});

export const adminUpdateProduct = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id || "");
  if (!id) throw badRequest("Product id is required");
  const parsed = productSchema.partial().safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid product payload", parsed.error.issues);
  const data = await svc.adminUpdateProduct(id, parsed.data);
  await recordAudit({ actor: req.authUser as any, action: "PRODUCT_UPDATE", resourceType: "Product", resourceId: id, after: data.product as any });
  return ok(res, data);
});

export const adminArchiveProduct = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id || "");
  if (!id) throw badRequest("Product id is required");
  const permanent = String(req.query.permanent || "").toLowerCase() === "true";
  if (permanent) {
    const data = await svc.adminDeleteProduct(id);
    await recordAudit({ actor: req.authUser as any, action: "PRODUCT_DELETE", resourceType: "Product", resourceId: id, after: data as any });
    return ok(res, data);
  }
  const data = await svc.adminArchiveProduct(id);
  await recordAudit({ actor: req.authUser as any, action: "PRODUCT_ARCHIVE", resourceType: "Product", resourceId: id, after: data.product as any });
  return ok(res, data);
});
