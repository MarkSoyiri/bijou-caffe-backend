import { Router } from "express";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import * as controller from "./category.controller.js";

export const adminCategoryRouter = Router();

adminCategoryRouter.get("/", requirePermission(PERMISSIONS.ADMIN_PRODUCTS_READ), controller.adminList);
adminCategoryRouter.post("/", requirePermission(PERMISSIONS.ADMIN_PRODUCTS_MANAGE), controller.adminCreate);
adminCategoryRouter.patch("/:id", requirePermission(PERMISSIONS.ADMIN_PRODUCTS_MANAGE), controller.adminUpdate);
adminCategoryRouter.delete("/:id", requirePermission(PERMISSIONS.ADMIN_PRODUCTS_MANAGE), controller.adminArchive);
