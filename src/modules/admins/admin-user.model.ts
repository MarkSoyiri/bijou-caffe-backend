import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import { ACCOUNT_STATUSES, ALL_ROLES, type AccountStatus, type Role } from "@bijou/shared";

export interface AdminUserDoc {
  userId: Types.ObjectId;
  adminRole: Role;
  permissions: string[];
  accountStatus: AccountStatus;
  createdAt: Date;
  updatedAt: Date;
}

export type AdminUserDocument = HydratedDocument<AdminUserDoc>;

const adminUserSchema = new Schema<AdminUserDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    adminRole: { type: String, enum: ALL_ROLES, required: true },
    permissions: { type: [String], default: [] },
    accountStatus: { type: String, enum: Object.values(ACCOUNT_STATUSES), default: ACCOUNT_STATUSES.ACTIVE, index: true },
  },
  { timestamps: true },
);

export const AdminUserModel: Model<AdminUserDoc> =
  (mongoose.models.AdminUser as Model<AdminUserDoc>) || mongoose.model<AdminUserDoc>("AdminUser", adminUserSchema);
