import { Router } from "express";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import * as controller from "./rider.controller.js";

export const adminRiderRouter = Router();

adminRiderRouter.get("/", requirePermission(PERMISSIONS.ADMIN_RIDERS_READ), controller.adminList);
adminRiderRouter.patch("/:id", requirePermission(PERMISSIONS.ADMIN_RIDERS_MANAGE), controller.adminUpdate);