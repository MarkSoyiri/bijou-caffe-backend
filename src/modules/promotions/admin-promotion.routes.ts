import { Router } from "express";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import * as controller from "./promotion.controller.js";

export const adminPromotionRouter = Router();

adminPromotionRouter.get("/", requirePermission(PERMISSIONS.ADMIN_PROMOTIONS_READ), controller.adminListPromotions);
adminPromotionRouter.post("/", requirePermission(PERMISSIONS.ADMIN_PROMOTIONS_MANAGE), controller.adminCreatePromotion);
adminPromotionRouter.get("/:id", requirePermission(PERMISSIONS.ADMIN_PROMOTIONS_READ), controller.adminGetPromotion);
adminPromotionRouter.patch("/:id", requirePermission(PERMISSIONS.ADMIN_PROMOTIONS_MANAGE), controller.adminUpdatePromotion);
adminPromotionRouter.post("/:id/activate", requirePermission(PERMISSIONS.ADMIN_PROMOTIONS_MANAGE), controller.adminActivatePromotion);
adminPromotionRouter.post("/:id/deactivate", requirePermission(PERMISSIONS.ADMIN_PROMOTIONS_MANAGE), controller.adminDeactivatePromotion);
adminPromotionRouter.post("/:id/archive", requirePermission(PERMISSIONS.ADMIN_PROMOTIONS_MANAGE), controller.adminArchivePromotion);
adminPromotionRouter.get("/:id/redemptions", requirePermission(PERMISSIONS.ADMIN_PROMOTIONS_READ), controller.adminListPromotionRedemptions);
adminPromotionRouter.get("/:id/analytics", requirePermission(PERMISSIONS.ADMIN_PROMOTIONS_READ), controller.adminPromotionAnalytics);
