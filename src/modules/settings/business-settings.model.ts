import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

export interface BusinessSettingsDoc {
  key: string;
  cafeInfo: {
    name: string;
    description: string | null;
  };
  contact: {
    email: string | null;
    phone: string | null;
    address: string | null;
  };
  openingHours: Array<{ day: string; open: string; close: string; closed: boolean }>;
  delivery: {
    enabled: boolean;
    baseFeePesewas: number;
    serviceAreas: string[];
  };
  operations: {
    acceptingOrders: boolean;
    pickupEnabled: boolean;
    deliveryEnabled: boolean;
    temporaryClosure: boolean;
    closureMessage: string | null;
  };
  preparation: {
    targetMinutes: number;
    delayedThresholdMinutes: number;
  };
  notifications: {
    newOrderSoundEnabled: boolean;
  };
  announcements: {
    enabled: boolean;
    message: string | null;
  };
  dispatch: {
    autoAssignEnabled: boolean;
    offerExpirySeconds: number;
    maxActiveDeliveriesPerRider: number;
  };
  reservations: {
    enabled: boolean;
    maxPartySize: number;
    defaultDurationMinutes: number;
    minLeadMinutes: number;
    maxAdvanceDays: number;
    dailyCapacity: number;
    slotIntervalMinutes: number;
  };
  orderConfirmation: {
    mode: "AUTOMATIC" | "MANUAL";
  };
  createdAt: Date;
  updatedAt: Date;
}

export type BusinessSettingsDocument = HydratedDocument<BusinessSettingsDoc>;

const businessSettingsSchema = new Schema<BusinessSettingsDoc>(
  {
    key: { type: String, required: true, unique: true, default: "default" },
    cafeInfo: {
      name: { type: String, default: "Bijou Caffe" },
      description: { type: String, default: null },
    },
    contact: {
      email: { type: String, default: null },
      phone: { type: String, default: "0530542266 / 0500080382" },
      address: { type: String, default: "13 Adomaa Cres, Kumasi" },
    },
    openingHours: {
      type: [
        {
          day: String,
          open: String,
          close: String,
          closed: { type: Boolean, default: false },
        },
      ],
      default: [
        { day: "Mon - Fri", open: "08:00", close: "22:00", closed: false },
      ],
    },
    delivery: {
      enabled: { type: Boolean, default: false },
      baseFeePesewas: { type: Number, default: 0 },
      serviceAreas: { type: [String], default: [] },
    },
    operations: {
      acceptingOrders: { type: Boolean, default: true },
      pickupEnabled: { type: Boolean, default: true },
      deliveryEnabled: { type: Boolean, default: false },
      temporaryClosure: { type: Boolean, default: false },
      closureMessage: { type: String, default: null },
    },
    preparation: {
      targetMinutes: { type: Number, default: 20 },
      delayedThresholdMinutes: { type: Number, default: 30 },
    },
    notifications: {
      newOrderSoundEnabled: { type: Boolean, default: true },
    },
    announcements: {
      enabled: { type: Boolean, default: true },
      message: { type: String, default: "Free coffee, join our first 1000." },
    },
    dispatch: {
      autoAssignEnabled: { type: Boolean, default: false },
      offerExpirySeconds: { type: Number, default: 120 },
      maxActiveDeliveriesPerRider: { type: Number, default: 1 },
    },
    reservations: {
      enabled: { type: Boolean, default: true },
      maxPartySize: { type: Number, default: 12 },
      defaultDurationMinutes: { type: Number, default: 90 },
      minLeadMinutes: { type: Number, default: 60 },
      maxAdvanceDays: { type: Number, default: 60 },
      dailyCapacity: { type: Number, default: 40 },
      slotIntervalMinutes: { type: Number, default: 30 },
    },
    orderConfirmation: {
      mode: { type: String, enum: ["AUTOMATIC", "MANUAL"], default: "MANUAL" },
    },
  },
  { timestamps: true },
);

export const BusinessSettingsModel: Model<BusinessSettingsDoc> =
  (mongoose.models.BusinessSettings as Model<BusinessSettingsDoc>) ||
  mongoose.model<BusinessSettingsDoc>("BusinessSettings", businessSettingsSchema);
