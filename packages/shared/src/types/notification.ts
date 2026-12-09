import type { NotificationChannel, NotificationDeliveryStatus, NotificationType } from "../constants/notifications.js";

export interface NotificationRecord {
  id: string;
  userId: string | null;
  type: NotificationType | string;
  title: string;
  message: string;
  orderReference: string | null;
  channel: NotificationChannel;
  status: NotificationDeliveryStatus;
  readAt: string | null;
  providerRef: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}
