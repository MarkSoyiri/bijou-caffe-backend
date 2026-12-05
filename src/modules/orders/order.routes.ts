import { Router } from "express";
import { authenticate, optionalAuthenticate } from "../../middleware/authenticate.js";
import * as controller from "./order.controller.js";

export const orderRouter = Router();

orderRouter.post("/checkout", optionalAuthenticate, controller.createCheckout);
orderRouter.get("/verify", optionalAuthenticate, controller.verifyPayment);
orderRouter.get("/my", authenticate, controller.getMyOrders);
orderRouter.get("/tracking/:reference", optionalAuthenticate, controller.getTracking);
orderRouter.post("/:reference/retry-payment", optionalAuthenticate, controller.retryPayment);
orderRouter.get("/:reference", optionalAuthenticate, controller.getOrderByReference);
