import { Router } from "express";
import { PERMISSIONS, ROLES } from "@bijou/shared";
import { authenticate } from "../../middleware/authenticate.js";
import { requirePermission, requireRoles } from "../../middleware/authorize.js";
import * as controller from "./rider.controller.js";
import * as deliveryController from "../deliveries/delivery.controller.js";

export const riderRouter = Router();

riderRouter.post("/register", controller.register);

riderRouter.use(authenticate, requireRoles(ROLES.RIDER));
riderRouter.get("/me", requirePermission(PERMISSIONS.RIDER_PROFILE_READ_SELF), controller.me);
riderRouter.patch("/availability", requirePermission(PERMISSIONS.RIDER_PROFILE_READ_SELF), controller.updateAvailability);
riderRouter.get("/deliveries", requirePermission(PERMISSIONS.RIDER_DELIVERIES_READ_SELF), deliveryController.riderList);
riderRouter.post("/deliveries/:id/accept", requirePermission(PERMISSIONS.RIDER_DELIVERIES_UPDATE_SELF), deliveryController.riderAccept);
riderRouter.post("/deliveries/:id/reject", requirePermission(PERMISSIONS.RIDER_DELIVERIES_UPDATE_SELF), deliveryController.riderReject);
riderRouter.patch("/deliveries/:id/status", requirePermission(PERMISSIONS.RIDER_DELIVERIES_UPDATE_SELF), deliveryController.riderUpdateStatus);
riderRouter.post("/location", requirePermission(PERMISSIONS.RIDER_PROFILE_READ_SELF), deliveryController.riderLocation);