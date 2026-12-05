import { Router } from "express";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import * as controller from "./order.controller.js";

export const adminOrderRouter = Router();

adminOrderRouter.get("/", requirePermission(PERMISSIONS.ADMIN_ORDERS_READ), controller.adminListOrders);
adminOrderRouter.post("/payments/reconcile-stale", requirePermission(PERMISSIONS.ADMIN_ORDERS_MANAGE), controller.reconcileStalePayments);
adminOrderRouter.get("/:reference", requirePermission(PERMISSIONS.ADMIN_ORDERS_READ), controller.adminGetOrder);
adminOrderRouter.patch("/:reference/status", requirePermission(PERMISSIONS.ADMIN_ORDERS_MANAGE), controller.adminUpdateOrderStatus);
adminOrderRouter.patch("/:reference/notes", requirePermission(PERMISSIONS.ADMIN_ORDERS_MANAGE), controller.adminUpdateOrderNotes);
adminOrderRouter.patch("/:reference/kitchen-status", requirePermission(PERMISSIONS.KITCHEN_ORDERS_UPDATE), controller.kitchenUpdateOrderStatus);
