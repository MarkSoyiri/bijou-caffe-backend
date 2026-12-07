import { z } from "zod";

export const eventPromotionSchema = z.object({
  enabled: z.boolean().default(false),
  discountType: z.enum(["PERCENT", "FIXED_PESAWAS"]).default("PERCENT"),
  discountValue: z.number().int().min(0).default(0),
  appliesTo: z.enum(["CATEGORY", "PRODUCT", "ALL"]).default("CATEGORY"),
  categorySlugs: z.array(z.string().trim().min(1)).default([]),
  productIds: z.array(z.string().trim().min(1)).default([]),
  offerTitle: z.string().trim().max(120).nullable().optional(),
  offerDescription: z.string().trim().max(500).nullable().optional(),
  promoCode: z.string().trim().max(60).nullable().optional(),
});

export const eventStatusSchema = z.enum(["DRAFT", "SCHEDULED", "PUBLISHED", "ARCHIVED"]);
export const eventTypeSchema = z.enum(["ONE_TIME", "RECURRING"]);
export const eventDisplayFrequencySchema = z.enum(["EVERY_VISIT", "ONCE_PER_SESSION", "ONCE_PER_DAY", "ONCE_UNTIL_EVENT_ENDS", "EVERY_LAUNCH"]);
export const eventAudienceSchema = z.enum(["HOMEPAGE_ONLY", "ALL_CUSTOMER_PAGES", "MENU_ONLY"]);
export const eventPopupStyleSchema = z.enum(["DEFAULT", "OVERLAY_BANNER_ALERT"]);
export const eventCtaTargetTypeSchema = z.enum(["NONE", "CUSTOM_URL", "MENU_ITEM", "CATEGORY", "RESERVATIONS", "EVENT_PAGE"]);
export const eventCtaThemeSchema = z.enum(["GREEN", "CREAM", "ESPRESSO"]);

const optionalUrl = z.string().trim().max(500).nullable().optional();

export const eventSchema = z.object({
  title: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(180).regex(/^[a-z0-9-]+$/),
  description: z.string().trim().max(2000).nullable().optional(),
  fullDescription: z.string().trim().max(8000).nullable().optional(),
  category: z.string().trim().max(80).nullable().optional(),
  image: optionalUrl,
  images: z.array(z.string().trim().min(1).max(500)).default([]),
  enabled: z.boolean().default(true), // legacy compat
  status: eventStatusSchema.default("DRAFT"),
  eventType: eventTypeSchema.default("ONE_TIME"),
  showOnHomepage: z.boolean().default(true),
  showOnSignature: z.boolean().default(true),
  showAsPopup: z.boolean().default(false),
  showAsBanner: z.boolean().default(false),
  audience: eventAudienceSchema.default("HOMEPAGE_ONLY"),
  popupPriority: z.number().int().min(0).max(1000).default(0),
  displayFrequency: eventDisplayFrequencySchema.default("ONCE_PER_SESSION"),
  displayDelaySeconds: z.number().int().min(0).max(300).default(2),
  minIntervalMinutes: z.number().int().min(0).max(10080).default(0),
  reappearAfterDismiss: z.boolean().default(false),
  recurringDay: z.number().int().min(0).max(6).nullable().optional(),
  recurringDays: z.array(z.number().int().min(0).max(6)).default([]),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  publishAt: z.string().nullable().optional(),
  unpublishAt: z.string().nullable().optional(),
  timezone: z.string().trim().max(80).nullable().optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  ctaLabel: z.string().trim().max(80).nullable().optional(),
  ctaHref: optionalUrl,
  ctaUrl: optionalUrl,
  popupStyle: eventPopupStyleSchema.default("DEFAULT"),
  ctaShowPill: z.boolean().default(true),
  ctaTargetType: eventCtaTargetTypeSchema.default("CUSTOM_URL"),
  ctaTargetValue: z.string().trim().max(500).nullable().optional(),
  ctaTheme: eventCtaThemeSchema.default("GREEN"),
  location: z.string().trim().max(200).nullable().optional(),
  featuredGames: z.array(z.string().trim().min(1).max(80)).default([]),
  reservationEnabled: z.boolean().default(false),
  promotion: eventPromotionSchema.nullable().optional(),
  displayOrder: z.number().int().default(0),
});

export const pricingQuoteRequestSchema = z.object({
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.number().int().min(1).max(50),
    selectedOptionIds: z.array(z.string()).default([]),
  })).min(1).max(100),
});

export type EventInput = z.infer<typeof eventSchema>;
export type PricingQuoteRequest = z.infer<typeof pricingQuoteRequestSchema>;
