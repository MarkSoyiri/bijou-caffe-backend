import { Router } from "express";
import { ROLES } from "@bijou/shared";
import { requireRoles } from "../../middleware/authorize.js";
import * as controller from "./admin-notification.controller.js";

export const adminNotificationRouter = Router();

adminNotificationRouter.use(requireRoles(ROLES.ADMIN, ROLES.MANAGER));
adminNotificationRouter.get("/", controller.adminListNotifications);
adminNotificationRouter.post("/:id/retry", controller.adminRetryNotification);
