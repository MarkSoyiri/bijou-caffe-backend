import { Router } from "express";
import { ROLES } from "@bijou/shared";
import { requireRoles } from "../../middleware/authorize.js";
import * as controller from "./event.controller.js";

export const adminEventRouter = Router();

adminEventRouter.use(requireRoles(ROLES.ADMIN, ROLES.MANAGER));
adminEventRouter.get("/", controller.adminListEvents);
adminEventRouter.get("/stats", controller.adminEventStats);
adminEventRouter.post("/", controller.adminCreateEvent);
adminEventRouter.get("/:id", controller.adminGetEvent);
adminEventRouter.patch("/:id", controller.adminUpdateEvent);
adminEventRouter.delete("/:id", controller.adminDeleteEvent);
adminEventRouter.post("/:id/duplicate", controller.adminDuplicateEvent);
