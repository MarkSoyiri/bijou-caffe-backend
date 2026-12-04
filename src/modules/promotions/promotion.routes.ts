import { Router } from "express";
import { optionalAuthenticate } from "../../middleware/authenticate.js";
import * as controller from "./promotion.controller.js";

export const promotionRouter = Router();

promotionRouter.post("/validate", optionalAuthenticate, controller.validatePromotion);
promotionRouter.get("/active", controller.listActivePromotions);
