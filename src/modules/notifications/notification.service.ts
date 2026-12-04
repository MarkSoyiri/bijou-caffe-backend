import { logger } from "../../config/logger.js";

export type NotificationEvent =
  | "PAYMENT_SUCCESSFUL"
  | "ORDER_RECEIVED"
  | "ORDER_CONFIRMED"
  | "ORDER_PREPARING"
  | "READY_FOR_PICKUP"
  | "RIDER_ASSIGNED"
  | "RIDER_ACCEPTED"
  | "RIDER_REJECTED"
  | "ORDER_COLLECTED"
  | "OUT_FOR_DELIVERY"
  | "ORDER_DELIVERED"
  | "DELIVERY_FAILED"
  | "NO_RIDER_AVAILABLE";

export async function emitOrderNotification(event: NotificationEvent, payload: { orderReference: string; userId?: string | null; phone?: string | null; email?: string | null }) {
  // Phase 3 foundation: structured notification hook. Real SMS/email/push providers can be wired here.
  logger.info({ notification: event, ...payload }, "order.notification");
}
