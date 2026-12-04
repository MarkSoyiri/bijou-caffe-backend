import { Router } from "express";
import * as orderController from "../orders/order.controller.js";

export const paymentRouter = Router();

paymentRouter.post("/webhook/paystack", orderController.paystackWebhook);
