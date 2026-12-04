import type { Request, Response } from "express";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { productQuerySchema } from "@bijou/shared";
import { getPublicProductBySlug, listPublicProducts } from "./product.service.js";
import { badRequest } from "../../utils/errors.js";

export const listProducts = asyncHandler(async (req: Request, res: Response) => {
  const parsed = productQuerySchema.safeParse(req.query);
  if (!parsed.success) throw badRequest("Invalid query parameters", parsed.error.issues);
  const data = await listPublicProducts(parsed.data);
  return ok(res, data);
});

export const getProductBySlug = asyncHandler(async (req: Request, res: Response) => {
  const slug = String(req.params.slug || "").toLowerCase().trim();
  if (!slug) throw badRequest("Slug is required");
  const data = await getPublicProductBySlug(slug);
  return ok(res, { product: data });
});
