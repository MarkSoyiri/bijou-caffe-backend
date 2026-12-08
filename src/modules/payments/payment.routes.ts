import { Router } from "express";
import * as orderController from "../orders/order.controller.js";

export const paymentRouter = Router();

// Canonical webhook endpoint (also keep legacy /webhook/paystack alias).
paymentRouter.post("/webhook", orderController.paystackWebhook);
paymentRouter.post("/webhook/paystack", orderController.paystackWebhook);
