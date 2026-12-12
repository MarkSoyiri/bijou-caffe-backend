import { z } from "zod";
import { BusinessSettingsModel } from "./business-settings.model.js";

const DEFAULTS = {
  key: "default",
  cafeInfo: { name: "Bijou Caffe", description: null },
  contact: { email: null, phone: "0530542266 / 0500080382", address: "13 Adomaa Cres, Kumasi" },
  openingHours: [
    { day: "Mon - Fri", open: "08:00", close: "22:00", closed: false },
  ],
  delivery: { enabled: false, baseFeePesewas: 0, serviceAreas: [] },
  operations: { acceptingOrders: true, pickupEnabled: true, deliveryEnabled: false, temporaryClosure: false, closureMessage: null },
  preparation: { targetMinutes: 20, delayedThresholdMinutes: 30 },
  notifications: { newOrderSoundEnabled: true },
  announcements: { enabled: true, message: "Free coffee, join our first 1000." },
  dispatch: { autoAssignEnabled: false, offerExpirySeconds: 120, maxActiveDeliveriesPerRider: 1 },
  reservations: { enabled: true, maxPartySize: 12, defaultDurationMinutes: 90, minLeadMinutes: 60, maxAdvanceDays: 60, dailyCapacity: 40, slotIntervalMinutes: 30 },
  orderConfirmation: { mode: "MANUAL" as "AUTOMATIC" | "MANUAL" },
};

const openingHourSchema = z.object({
  day: z.string().trim().min(1).max(20),
  open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  closed: z.boolean().default(false),
});

const updateSettingsSchema = z.object({
  cafeInfo: z.object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).nullable().optional(),
  }).partial().optional(),
  contact: z.object({
    email: z.string().trim().email().max(200).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    address: z.string().trim().max(300).nullable().optional(),
  }).partial().optional(),
  openingHours: z.array(openingHourSchema).max(14).optional(),
  delivery: z.object({
    enabled: z.boolean().optional(),
    baseFeePesewas: z.number().int().min(0).max(1_000_000).optional(),
    serviceAreas: z.array(z.string().trim().min(1).max(80)).max(100).optional(),
  }).partial().optional(),
  operations: z.object({
    acceptingOrders: z.boolean().optional(),
    pickupEnabled: z.boolean().optional(),
    deliveryEnabled: z.boolean().optional(),
    temporaryClosure: z.boolean().optional(),
    closureMessage: z.string().trim().max(300).nullable().optional(),
  }).partial().optional(),
  preparation: z.object({
    targetMinutes: z.number().int().min(1).max(240).optional(),
    delayedThresholdMinutes: z.number().int().min(1).max(480).optional(),
  }).partial().optional(),
  notifications: z.object({
    newOrderSoundEnabled: z.boolean().optional(),
  }).partial().optional(),
  announcements: z.object({
    enabled: z.boolean().optional(),
    message: z.string().trim().max(500).nullable().optional(),
  }).partial().optional(),
  dispatch: z.object({
    autoAssignEnabled: z.boolean().optional(),
    offerExpirySeconds: z.number().int().min(15).max(3600).optional(),
    maxActiveDeliveriesPerRider: z.number().int().min(1).max(20).optional(),
  }).partial().optional(),
  reservations: z.object({
    enabled: z.boolean().optional(),
    maxPartySize: z.number().int().min(1).max(100).optional(),
    defaultDurationMinutes: z.number().int().min(15).max(480).optional(),
    minLeadMinutes: z.number().int().min(0).max(10080).optional(),
    maxAdvanceDays: z.number().int().min(1).max(365).optional(),
    dailyCapacity: z.number().int().min(1).max(1000).optional(),
    slotIntervalMinutes: z.number().int().min(5).max(120).optional(),
  }).partial().optional(),
  orderConfirmation: z.object({
    mode: z.enum(["AUTOMATIC", "MANUAL"]).optional(),
  }).partial().optional(),
}).strict();

export async function getSettings() {
  let doc = await BusinessSettingsModel.findOne({ key: "default" }).lean();
  if (!doc) {
    doc = await BusinessSettingsModel.create(DEFAULTS) as any;
    doc = await BusinessSettingsModel.findOne({ key: "default" }).lean();
  }
  return { settings: doc };
}

export async function getPublicSettings() {
  const { settings } = await getSettings();
  const s = settings as any;
  return {
    settings: {
      cafeInfo: s?.cafeInfo ?? DEFAULTS.cafeInfo,
      contact: s?.contact ?? DEFAULTS.contact,
      openingHours: Array.isArray(s?.openingHours) ? s.openingHours : [],
      delivery: {
        enabled: s?.delivery?.enabled ?? DEFAULTS.delivery.enabled,
        baseFeePesewas: Math.max(0, Number(s?.delivery?.baseFeePesewas ?? DEFAULTS.delivery.baseFeePesewas ?? 0)),
      },
    },
  };
}

export async function updateSettings(patch: Record<string, any>) {
  const parsed = updateSettingsSchema.parse(patch ?? {});
  const $set: Record<string, any> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (value !== undefined) $set[key] = value;
  }
  const doc = await BusinessSettingsModel.findOneAndUpdate(
    { key: "default" },
    { $setOnInsert: { key: "default" }, ...(Object.keys($set).length ? { $set } : {}) },
    { new: true, upsert: true, runValidators: true },
  ).lean();
  return { settings: doc };
}