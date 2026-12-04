import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export const LEAVE_STATUSES = ["PENDING","APPROVED","REJECTED","CANCELLED"] as const;
export type LeaveStatus = typeof LEAVE_STATUSES[number];

export interface LeaveRequestDoc {
  userId: Types.ObjectId;
  employeeId: Types.ObjectId;
  startDate: Date;
  endDate: Date;
  type: string;
  reason: string | null;
  status: LeaveStatus;
  reviewedBy: Types.ObjectId | null;
  reviewedAt: Date | null;
  reviewNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type LeaveRequestDocument = HydratedDocument<LeaveRequestDoc>;

const schema = new Schema<LeaveRequestDoc>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  employeeId: { type: Schema.Types.ObjectId, ref: "EmployeeProfile", required: true, index: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  type: { type: String, default: "GENERAL", trim: true },
  reason: { type: String, default: null },
  status: { type: String, enum: LEAVE_STATUSES, default: "PENDING", index: true },
  reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  reviewedAt: { type: Date, default: null },
  reviewNote: { type: String, default: null },
}, { timestamps: true });

schema.index({ startDate: 1, endDate: 1 });

export const LeaveRequestModel: Model<LeaveRequestDoc> =
  (mongoose.models.LeaveRequest as Model<LeaveRequestDoc>) || mongoose.model<LeaveRequestDoc>("LeaveRequest", schema);
