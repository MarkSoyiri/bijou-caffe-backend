import { Router } from "express";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import * as controller from "./experience.controller.js";

export const adminExperienceRouter = Router();

adminExperienceRouter.get("/", requirePermission(PERMISSIONS.ADMIN_EXPERIENCES_READ), controller.adminListExperiences);
adminExperienceRouter.post("/", requirePermission(PERMISSIONS.ADMIN_EXPERIENCES_MANAGE), controller.adminCreateExperience);
adminExperienceRouter.put("/reorder", requirePermission(PERMISSIONS.ADMIN_EXPERIENCES_MANAGE), controller.adminReorderExperiences);
adminExperienceRouter.put("/signature-dishes/reorder", requirePermission(PERMISSIONS.ADMIN_EXPERIENCES_MANAGE), controller.adminReorderSignatureDishes);
adminExperienceRouter.get("/:id", requirePermission(PERMISSIONS.ADMIN_EXPERIENCES_READ), controller.adminGetExperience);
adminExperienceRouter.patch("/:id", requirePermission(PERMISSIONS.ADMIN_EXPERIENCES_MANAGE), controller.adminUpdateExperience);
adminExperienceRouter.post("/:id/publish", requirePermission(PERMISSIONS.ADMIN_EXPERIENCES_MANAGE), controller.adminPublishExperience);
adminExperienceRouter.post("/:id/unpublish", requirePermission(PERMISSIONS.ADMIN_EXPERIENCES_MANAGE), controller.adminUnpublishExperience);
adminExperienceRouter.post("/:id/archive", requirePermission(PERMISSIONS.ADMIN_EXPERIENCES_MANAGE), controller.adminArchiveExperience);
