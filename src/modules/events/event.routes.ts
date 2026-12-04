import { Router } from "express";
import * as controller from "./event.controller.js";

export const eventRouter = Router();

eventRouter.get("/", controller.listPublicEvents);
eventRouter.get("/signature", controller.listSignatureEvents);
eventRouter.get("/popups", controller.listPublicPopupEvents);
eventRouter.post("/quote", controller.quotePricing);
eventRouter.post("/:id/track/impression", controller.trackEventImpression);
eventRouter.post("/:id/track/dismissal", controller.trackEventDismissal);
eventRouter.post("/:id/track/cta", controller.trackEventCtaClick);
