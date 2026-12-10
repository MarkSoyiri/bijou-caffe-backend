import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import * as controller from "./notification.controller.js";

export const notificationRouter = Router();

notificationRouter.use(authenticate);
notificationRouter.get("/", controller.listMyNotifications);
notificationRouter.get("/unread-count", controller.getMyUnreadCount);
notificationRouter.get("/preferences", controller.getMyNotificationPreferences);
notificationRouter.patch("/preferences", controller.updateMyNotificationPreferences);
notificationRouter.get("/push/vapid-public-key", controller.getVapidPublicKey);
notificationRouter.get("/push/status", controller.getMyPushSubscriptionStatus);
notificationRouter.post("/push/subscribe", controller.subscribePush);
notificationRouter.post("/push/unsubscribe", controller.unsubscribePush);
notificationRouter.post("/read-all", controller.markAllMyNotificationsRead);
notificationRouter.patch("/:id/read", controller.markMyNotificationRead);
