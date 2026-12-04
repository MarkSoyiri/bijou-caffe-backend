import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import { DELIVERY_STATUSES, type DeliveryStatus } from "@bijou/shared";

export interface DeliveryProofDoc {
  type: "CODE" | "PHOTO" | "RECIPIENT_NAME" | null;
  value: string | null;
  note: string | null;
  confirmedByRiderId: Types.ObjectId | null;
  confirmedAt: Date | null;
}

export interface DeliveryDoc {
  orderId: Types.ObjectId;
  orderReference: string;
  riderId: Types.ObjectId | null;
  riderUserId: Types.ObjectId | null;
  status: DeliveryStatus;
  assignedAt: Date | null;
  assignedBy: Types.ObjectId | null;
  offeredAt: Date | null;
  assignmentExpiresAt: Date | null;
  acceptedAt: Date | null;
  rejectedAt: Date | null;
  rejectionReason: string | null;
  arrivedAt: Date | null;
  collectedAt: Date | null;
  outForDeliveryAt: Date | null;
  deliveredAt: Date | null;
  failedAt: Date | null;
  failureReason: string | null;
  deliveryNotes: string | null;
  cancelledReason: string | null;
  proof: DeliveryProofDoc | null;
  pickupLocation: { address: string; lat: number | null; lng: number | null } | null;
  dropoffLocation: { address: string; lat: number | null; lng: number | null } | null;
  riderLocation: { lat: number; lng: number; updatedAt: Date } | null;
  statusHistory: Array<{ status: DeliveryStatus; note: string | null; actorId: Types.ObjectId | null; actorRole: string | null; createdAt: Date }>;
  createdAt: Date;
  updatedAt: Date;
}

export type DeliveryDocument = HydratedDocument<DeliveryDoc>;

const historySchema = new Schema({
  status: { type: String, enum: Object.values(DELIVERY_STATUSES), required: true },
  note: { type: String, default: null },
  actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  actorRole: { type: String, default: null },
  createdAt: { type: Date, default: () => new Date() },
}, { _id: false });

const proofSchema = new Schema({
  type: { type: String, enum: ["CODE", "PHOTO", "RECIPIENT_NAME", null], default: null },
  value: { type: String, default: null },
  note: { type: String, default: null },
  confirmedByRiderId: { type: Schema.Types.ObjectId, ref: "Rider", default: null },
  confirmedAt: { type: Date, default: null },
}, { _id: false });

const deliverySchema = new Schema<DeliveryDoc>({
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, unique: true, index: true },
  orderReference: { type: String, required: true, index: true },
  riderId: { type: Schema.Types.ObjectId, ref: "Rider", default: null, index: true },
  riderUserId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
  status: { type: String, enum: Object.values(DELIVERY_STATUSES), default: DELIVERY_STATUSES.PENDING_ASSIGNMENT, index: true },
  assignedAt: { type: Date, default: null },
  assignedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  offeredAt: { type: Date, default: null },
  assignmentExpiresAt: { type: Date, default: null },
  acceptedAt: { type: Date, default: null },
  rejectedAt: { type: Date, default: null },
  rejectionReason: { type: String, default: null },
  arrivedAt: { type: Date, default: null },
  collectedAt: { type: Date, default: null },
  outForDeliveryAt: { type: Date, default: null },
  deliveredAt: { type: Date, default: null },
  failedAt: { type: Date, default: null },
  failureReason: { type: String, default: null },
  deliveryNotes: { type: String, default: null },
  cancelledReason: { type: String, default: null },
  proof: { type: proofSchema, default: null },
  pickupLocation: { type: new Schema({ address: String, lat: Number, lng: Number }, { _id: false }), default: null },
  dropoffLocation: { type: new Schema({ address: String, lat: Number, lng: Number }, { _id: false }), default: null },
  riderLocation: { type: new Schema({ lat: Number, lng: Number, updatedAt: Date }, { _id: false }), default: null },
  statusHistory: { type: [historySchema], default: [] },
}, { timestamps: true });

export const DeliveryModel: Model<DeliveryDoc> =
  (mongoose.models.Delivery as Model<DeliveryDoc>) || mongoose.model<DeliveryDoc>("Delivery", deliverySchema);