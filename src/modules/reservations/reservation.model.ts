import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export interface ReservationHistoryDoc {
  status: string;
  action: string;
  note: string | null;
  actorId: Types.ObjectId | null;
  actorRole: string | null;
  createdAt: Date;
}

export interface ReservationDoc {
  reference: string;
  customerName: string;
  phone: string;
  email: string | null;
  partySize: number;
  date: string;
  time: string;
  durationMinutes: number;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "REJECTED" | "COMPLETED" | "CHECKED_IN" | "NO_SHOW";
  notes: string | null;
  internalNotes: string | null;
  cancellationReason: string | null;
  rejectionReason: string | null;
  userId: Types.ObjectId | null;
  statusHistory: ReservationHistoryDoc[];
  createdAt: Date;
  updatedAt: Date;
}

export type ReservationDocument = HydratedDocument<ReservationDoc>;

const historySchema = new Schema<ReservationHistoryDoc>({
  status: { type: String, required: true },
  action: { type: String, required: true },
  note: { type: String, default: null },
  actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  actorRole: { type: String, default: null },
  createdAt: { type: Date, default: () => new Date() },
}, { _id: false });

const schema = new Schema<ReservationDoc>({
  reference: { type: String, index: true },
  customerName: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  email: { type: String, default: null },
  partySize: { type: Number, required: true, min: 1 },
  date: { type: String, required: true },
  time: { type: String, required: true },
  durationMinutes: { type: Number, default: 90, min: 15 },
  status: { type: String, enum: ["PENDING", "CONFIRMED", "CANCELLED", "REJECTED", "COMPLETED", "CHECKED_IN", "NO_SHOW"], default: "PENDING", index: true },
  notes: { type: String, default: null },
  internalNotes: { type: String, default: null },
  cancellationReason: { type: String, default: null },
  rejectionReason: { type: String, default: null },
  userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  statusHistory: { type: [historySchema], default: [] },
}, { timestamps: true });

schema.index({ createdAt: -1 });

export const ReservationModel: Model<ReservationDoc> =
  (mongoose.models.Reservation as Model<ReservationDoc>) || mongoose.model<ReservationDoc>("Reservation", schema);