import { Router } from "express";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import * as controller from "./delivery.controller.js";

export const adminDeliveryRouter = Router();

adminDeliveryRouter.get("/", requirePermission(PERMISSIONS.ADMIN_DELIVERIES_READ), controller.adminList);
adminDeliveryRouter.get("/dispatch", requirePermission(PERMISSIONS.ADMIN_DELIVERIES_READ), controller.adminDispatch);
adminDeliveryRouter.get("/:id", requirePermission(PERMISSIONS.ADMIN_DELIVERIES_READ), controller.adminGet);
adminDeliveryRouter.post("/:id/assign", requirePermission(PERMISSIONS.ADMIN_DELIVERIES_MANAGE), controller.adminAssign);
adminDeliveryRouter.post("/:id/auto-assign", requirePermission(PERMISSIONS.ADMIN_DELIVERIES_MANAGE), controller.adminAutoAssign);
adminDeliveryRouter.post("/:id/unassign", requirePermission(PERMISSIONS.ADMIN_DELIVERIES_MANAGE), controller.adminUnassign);
adminDeliveryRouter.post("/:id/intervene", requirePermission(PERMISSIONS.ADMIN_DELIVERIES_MANAGE), controller.adminIntervene);