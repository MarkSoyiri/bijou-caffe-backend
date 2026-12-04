import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export const EMPLOYEE_DEPARTMENTS = ["Administration","Kitchen","Delivery","Customer Support","Management","Other"] as const;
export type EmployeeDepartment = typeof EMPLOYEE_DEPARTMENTS[number];
export const EMPLOYMENT_TYPES = ["FULL_TIME","PART_TIME","CONTRACT","INTERN"] as const;
export type EmploymentType = typeof EMPLOYMENT_TYPES[number];
export const EMPLOYMENT_STATUSES = ["ACTIVE","INACTIVE","SUSPENDED"] as const;
export type EmploymentStatus = typeof EMPLOYMENT_STATUSES[number];

export interface EmployeeProfileDoc {
  userId: Types.ObjectId;
  employeeId: string;
  department: EmployeeDepartment;
  jobTitle: string;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  startDate: Date | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  profilePhoto: string | null;
  internalNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type EmployeeProfileDocument = HydratedDocument<EmployeeProfileDoc>;

const schema = new Schema<EmployeeProfileDoc>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
  employeeId: { type: String, required: true, unique: true, index: true },
  department: { type: String, enum: EMPLOYEE_DEPARTMENTS, required: true, index: true },
  jobTitle: { type: String, required: true, trim: true, maxlength: 120 },
  employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: "FULL_TIME" },
  employmentStatus: { type: String, enum: EMPLOYMENT_STATUSES, default: "ACTIVE", index: true },
  startDate: { type: Date, default: null },
  emergencyContactName: { type: String, default: null },
  emergencyContactPhone: { type: String, default: null },
  profilePhoto: { type: String, default: null },
  internalNotes: { type: String, default: null },
}, { timestamps: true });

export const EmployeeProfileModel: Model<EmployeeProfileDoc> =
  (mongoose.models.EmployeeProfile as Model<EmployeeProfileDoc>) || mongoose.model<EmployeeProfileDoc>("EmployeeProfile", schema);
