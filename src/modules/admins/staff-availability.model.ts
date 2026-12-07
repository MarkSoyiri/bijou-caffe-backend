import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export const AVAILABILITY_TYPES = ["WEEKLY", "DATE"] as const;
export type AvailabilityType = typeof AVAILABILITY_TYPES[number];
export const AVAILABILITY_STATUSES = ["AVAILABLE", "UNAVAILABLE"] as const;
export type AvailabilityStatus = typeof AVAILABILITY_STATUSES[number];

export interface StaffAvailabilityDoc {
  userId: Types.ObjectId;
  employeeId: Types.ObjectId;
  type: AvailabilityType;
  dayOfWeek: number | null; // 0=Sun..6=Sat for WEEKLY
  date: Date | null; // for DATE override
  startTime: string;
  endTime: string;
  status: AvailabilityStatus;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type StaffAvailabilityDocument = HydratedDocument<StaffAvailabilityDoc>;

const schema = new Schema<StaffAvailabilityDoc>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  employeeId: { type: Schema.Types.ObjectId, ref: "EmployeeProfile", required: true, index: true },
  type: { type: String, enum: AVAILABILITY_TYPES, required: true, index: true },
  dayOfWeek: { type: Number, min: 0, max: 6, default: null },
  date: { type: Date, default: null },
  startTime: { type: String, required: true, trim: true },
  endTime: { type: String, required: true, trim: true },
  status: { type: String, enum: AVAILABILITY_STATUSES, default: "AVAILABLE" },
  notes: { type: String, default: null },
}, { timestamps: true });

schema.index({ userId: 1, type: 1, dayOfWeek: 1 });
schema.index({ userId: 1, date: 1 });

export const StaffAvailabilityModel: Model<StaffAvailabilityDoc> =
  (mongoose.models.StaffAvailability as Model<StaffAvailabilityDoc>) || mongoose.model<StaffAvailabilityDoc>("StaffAvailability", schema);

export interface StaffClockRecordDoc {
  userId: Types.ObjectId;
  employeeId: Types.ObjectId;
  clockInAt: Date;
  clockOutAt: Date | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export type StaffClockRecordDocument = HydratedDocument<StaffClockRecordDoc>;
const clockSchema = new Schema<StaffClockRecordDoc>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  employeeId: { type: Schema.Types.ObjectId, ref: "EmployeeProfile", required: true, index: true },
  clockInAt: { type: Date, required: true },
  clockOutAt: { type: Date, default: null },
  notes: { type: String, default: null },
}, { timestamps: true });
clockSchema.index({ userId: 1, clockInAt: -1 });
export const StaffClockRecordModel: Model<StaffClockRecordDoc> =
  (mongoose.models.StaffClockRecord as Model<StaffClockRecordDoc>) || mongoose.model<StaffClockRecordDoc>("StaffClockRecord", clockSchema);
