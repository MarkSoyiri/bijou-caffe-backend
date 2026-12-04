import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import { ACCOUNT_STATUSES, RIDER_AVAILABILITY, type AccountStatus, type RiderAvailability } from "@bijou/shared";

export interface RiderDoc {
  userId: Types.ObjectId;
  vehicleType: string | null;
  vehicleRegistration: string | null;
  profilePhoto: string | null;
  availability: RiderAvailability;
  accountStatus: AccountStatus;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED";
  currentLocation: { lat: number; lng: number; updatedAt: Date } | null;
  createdAt: Date;
  updatedAt: Date;
}

export type RiderDocument = HydratedDocument<RiderDoc>;

const riderSchema = new Schema<RiderDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    vehicleType: { type: String, trim: true, maxlength: 60, default: null },
    vehicleRegistration: { type: String, trim: true, maxlength: 60, default: null },
    profilePhoto: { type: String, default: null },
    availability: { type: String, enum: Object.values(RIDER_AVAILABILITY), default: RIDER_AVAILABILITY.OFFLINE, index: true },
    accountStatus: { type: String, enum: Object.values(ACCOUNT_STATUSES), default: ACCOUNT_STATUSES.ACTIVE, index: true },
    approvalStatus: { type: String, enum: ["PENDING", "APPROVED", "REJECTED", "SUSPENDED"], default: "PENDING", index: true },
    currentLocation: {
      type: new Schema({ lat: Number, lng: Number, updatedAt: Date }, { _id: false }),
      default: null,
    },
  },
  { timestamps: true },
);

export const RiderModel: Model<RiderDoc> =
  (mongoose.models.Rider as Model<RiderDoc>) || mongoose.model<RiderDoc>("Rider", riderSchema);
