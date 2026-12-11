import mongoose, { Schema, type InferSchemaType } from "mongoose";
import { NOTIFICATION_CHANNELS, NOTIFICATION_DELIVERY_STATUSES } from "@bijou/shared";

const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    type: { type: String, required: true, index: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    orderReference: { type: String, default: null, index: true },
    orderId: { type: Schema.Types.ObjectId, ref: "Order", default: null },
    actionUrl: { type: String, default: null },
    channel: { type: String, enum: Object.values(NOTIFICATION_CHANNELS), required: true, index: true },
    status: { type: String, enum: Object.values(NOTIFICATION_DELIVERY_STATUSES), required: true, default: NOTIFICATION_DELIVERY_STATUSES.PENDING, index: true },
    readAt: { type: Date, default: null, index: true },
    providerRef: { type: String, default: null },
    failureReason: { type: String, default: null },
    dedupeKey: { type: String, required: true, unique: true },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ channel: 1, status: 1, createdAt: -1 });

export type NotificationDoc = InferSchemaType<typeof notificationSchema> & { _id: mongoose.Types.ObjectId; createdAt: Date; updatedAt: Date };

export const NotificationModel =
  (mongoose.models.Notification as mongoose.Model<NotificationDoc>) ||
  mongoose.model<NotificationDoc>("Notification", notificationSchema);
