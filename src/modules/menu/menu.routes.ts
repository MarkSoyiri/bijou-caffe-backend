import { Router } from "express";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { getPublicCategories, getPublicMenu } from "../products/product.service.js";

export const menuRouter = Router();

menuRouter.get("/", asyncHandler(async (_req, res) => {
  const data = await getPublicMenu();
  return ok(res, data);
}));

menuRouter.get("/categories", asyncHandler(async (_req, res) => {
  const categories = await getPublicCategories();
  return ok(res, { categories });
}));
