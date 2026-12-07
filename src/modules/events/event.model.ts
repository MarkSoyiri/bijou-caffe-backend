import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";

export interface EventPromotionDoc {
  enabled: boolean;
  discountType: "PERCENT" | "FIXED_PESAWAS";
  discountValue: number;
  appliesTo: "CATEGORY" | "PRODUCT" | "ALL";
  categorySlugs: string[];
  productIds: string[];
  offerTitle?: string | null;
  offerDescription?: string | null;
  promoCode?: string | null;
}

export interface EventAnalyticsDoc {
  impressions: number;
  uniqueImpressions: number;
  dismissals: number;
  ctaClicks: number;
}

export interface EventDoc {
  title: string;
  slug: string;
  description: string | null;
  fullDescription: string | null;
  category: string | null;
  image: string | null;
  images: string[];
  enabled: boolean; // legacy compat
  status: "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED";
  eventType: "ONE_TIME" | "RECURRING";
  showOnHomepage: boolean;
  showOnSignature: boolean;
  showAsPopup: boolean;
  showAsBanner: boolean;
  audience: "HOMEPAGE_ONLY" | "ALL_CUSTOMER_PAGES" | "MENU_ONLY";
  popupPriority: number;
  displayFrequency: "EVERY_VISIT" | "ONCE_PER_SESSION" | "ONCE_PER_DAY" | "ONCE_UNTIL_EVENT_ENDS" | "EVERY_LAUNCH";
  displayDelaySeconds: number;
  minIntervalMinutes: number;
  reappearAfterDismiss: boolean;
  recurringDay: number | null; // legacy
  recurringDays: number[];
  startDate: Date | null;
  endDate: Date | null;
  publishAt: Date | null;
  unpublishAt: Date | null;
  timezone: string | null;
  startTime: string | null;
  endTime: string | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  ctaUrl: string | null;
  popupStyle: "DEFAULT" | "OVERLAY_BANNER_ALERT";
  ctaShowPill: boolean;
  ctaTargetType: "NONE" | "CUSTOM_URL" | "MENU_ITEM" | "CATEGORY" | "RESERVATIONS" | "EVENT_PAGE";
  ctaTargetValue: string | null;
  ctaTheme: "GREEN" | "CREAM" | "ESPRESSO";
  location: string | null;
  featuredGames: string[];
  reservationEnabled: boolean;
  promotion: EventPromotionDoc | null;
  displayOrder: number;
  analytics: EventAnalyticsDoc;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type EventDocument = HydratedDocument<EventDoc>;

const promotionSchema = new Schema<EventPromotionDoc>(
  {
    enabled: { type: Boolean, default: false },
    discountType: { type: String, enum: ["PERCENT", "FIXED_PESAWAS"], default: "PERCENT" },
    discountValue: { type: Number, default: 0, min: 0 },
    appliesTo: { type: String, enum: ["CATEGORY", "PRODUCT", "ALL"], default: "CATEGORY" },
    categorySlugs: { type: [String], default: [] },
    productIds: { type: [String], default: [] },
    offerTitle: { type: String, default: null },
    offerDescription: { type: String, default: null },
    promoCode: { type: String, default: null },
  },
  { _id: false },
);

const analyticsSchema = new Schema<EventAnalyticsDoc>(
  {
    impressions: { type: Number, default: 0 },
    uniqueImpressions: { type: Number, default: 0 },
    dismissals: { type: Number, default: 0 },
    ctaClicks: { type: Number, default: 0 },
  },
  { _id: false },
);

const eventSchema = new Schema<EventDoc>(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    description: { type: String, default: null, maxlength: 2000 },
    fullDescription: { type: String, default: null, maxlength: 8000 },
    category: { type: String, default: null, maxlength: 80, index: true },
    image: { type: String, default: null },
    images: { type: [String], default: [] },
    enabled: { type: Boolean, default: true, index: true },
    status: { type: String, enum: ["DRAFT", "SCHEDULED", "PUBLISHED", "ARCHIVED"], default: "DRAFT", index: true },
    eventType: { type: String, enum: ["ONE_TIME", "RECURRING"], default: "ONE_TIME" },
    showOnHomepage: { type: Boolean, default: true, index: true },
    showOnSignature: { type: Boolean, default: true, index: true },
    showAsPopup: { type: Boolean, default: false, index: true },
    showAsBanner: { type: Boolean, default: false },
    audience: { type: String, enum: ["HOMEPAGE_ONLY", "ALL_CUSTOMER_PAGES", "MENU_ONLY"], default: "HOMEPAGE_ONLY" },
    popupPriority: { type: Number, default: 0 },
    displayFrequency: { type: String, enum: ["EVERY_VISIT", "ONCE_PER_SESSION", "ONCE_PER_DAY", "ONCE_UNTIL_EVENT_ENDS", "EVERY_LAUNCH"], default: "ONCE_PER_SESSION" },
    displayDelaySeconds: { type: Number, default: 2, min: 0, max: 300 },
    minIntervalMinutes: { type: Number, default: 0, min: 0 },
    reappearAfterDismiss: { type: Boolean, default: false },
    recurringDay: { type: Number, default: null, min: 0, max: 6 },
    recurringDays: { type: [Number], default: [] },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    publishAt: { type: Date, default: null, index: true },
    unpublishAt: { type: Date, default: null, index: true },
    timezone: { type: String, default: "Africa/Accra" },
    startTime: { type: String, default: null },
    endTime: { type: String, default: null },
    ctaLabel: { type: String, default: null, maxlength: 80 },
    ctaHref: { type: String, default: null, maxlength: 500 },
    ctaUrl: { type: String, default: null, maxlength: 500 },
    popupStyle: { type: String, enum: ["DEFAULT", "OVERLAY_BANNER_ALERT"], default: "DEFAULT" },
    ctaShowPill: { type: Boolean, default: true },
    ctaTargetType: { type: String, enum: ["NONE", "CUSTOM_URL", "MENU_ITEM", "CATEGORY", "RESERVATIONS", "EVENT_PAGE"], default: "CUSTOM_URL" },
    ctaTargetValue: { type: String, default: null, maxlength: 500 },
    ctaTheme: { type: String, enum: ["GREEN", "CREAM", "ESPRESSO"], default: "GREEN" },
    location: { type: String, default: null, maxlength: 200 },
    featuredGames: { type: [String], default: [] },
    reservationEnabled: { type: Boolean, default: false },
    promotion: { type: promotionSchema, default: null },
    displayOrder: { type: Number, default: 0 },
    analytics: { type: analyticsSchema, default: () => ({ impressions: 0, uniqueImpressions: 0, dismissals: 0, ctaClicks: 0 }) },
    createdBy: { type: String, default: null },
    updatedBy: { type: String, default: null },
  },
  { timestamps: true },
);

eventSchema.index({ status: 1, showAsPopup: 1, popupPriority: -1 });
eventSchema.index({ publishAt: 1, unpublishAt: 1, status: 1 });

export const EventModel: Model<EventDoc> =
  (mongoose.models.Event as Model<EventDoc>) || mongoose.model<EventDoc>("Event", eventSchema);
