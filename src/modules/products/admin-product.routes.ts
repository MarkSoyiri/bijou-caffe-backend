import { Router } from "express";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import * as controller from "./admin-product.controller.js";

export const adminProductRouter = Router();

adminProductRouter.get("/", requirePermission(PERMISSIONS.ADMIN_PRODUCTS_READ), controller.adminListProducts);
adminProductRouter.post("/", requirePermission(PERMISSIONS.ADMIN_PRODUCTS_MANAGE), controller.adminCreateProduct);
adminProductRouter.patch("/:id", requirePermission(PERMISSIONS.ADMIN_PRODUCTS_MANAGE), controller.adminUpdateProduct);
adminProductRouter.delete("/:id", requirePermission(PERMISSIONS.ADMIN_PRODUCTS_MANAGE), controller.adminArchiveProduct);
