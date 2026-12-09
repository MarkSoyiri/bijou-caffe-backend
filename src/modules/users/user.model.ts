import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";
import { ACCOUNT_STATUSES, ALL_ROLES, type AccountStatus, type Role } from "@bijou/shared";

export interface UserDoc {
  fullName: string;
  email: string;
  phone: string | null;
  passwordHash: string | null;
  role: Role;
  accountStatus: AccountStatus;
  notificationPreferences?: {
    promotionalEmail: boolean;
    promotionalSms: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<UserDoc>;

const userSchema = new Schema<UserDoc>(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 255, unique: true, index: true },
    phone: { type: String, trim: true, maxlength: 20, default: null },
    passwordHash: { type: String, default: null, select: false },
    role: { type: String, enum: ALL_ROLES, required: true, index: true },
    accountStatus: { type: String, enum: Object.values(ACCOUNT_STATUSES), default: ACCOUNT_STATUSES.ACTIVE, index: true },
    notificationPreferences: {
      promotionalEmail: { type: Boolean, default: false },
      promotionalSms: { type: Boolean, default: false },
    },
  },
  { timestamps: true },
);

userSchema.index({ role: 1, accountStatus: 1 });

export const UserModel: Model<UserDoc> =
  (mongoose.models.User as Model<UserDoc>) || mongoose.model<UserDoc>("User", userSchema);
