import { Router } from "express";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import * as controller from "./settings.controller.js";

export const adminSettingsRouter = Router();

adminSettingsRouter.get("/", requirePermission(PERMISSIONS.ADMIN_SETTINGS_READ), controller.getSettings);
adminSettingsRouter.patch("/", requirePermission(PERMISSIONS.ADMIN_SETTINGS_MANAGE), controller.updateSettings);