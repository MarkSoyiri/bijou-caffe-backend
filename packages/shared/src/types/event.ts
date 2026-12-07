export type EventPromotionDiscountType = "PERCENT" | "FIXED_PESAWAS";

export interface EventPromotion {
  enabled: boolean;
  discountType: EventPromotionDiscountType;
  discountValue: number;
  appliesTo: "CATEGORY" | "PRODUCT" | "ALL";
  categorySlugs: string[];
  productIds: string[];
  // extended optional promo info for announcements
  offerTitle?: string | null;
  offerDescription?: string | null;
  promoCode?: string | null;
}

export type EventStatus = "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED";
export type EventType = "ONE_TIME" | "RECURRING";
export type EventDisplayFrequency = "EVERY_VISIT" | "ONCE_PER_SESSION" | "ONCE_PER_DAY" | "ONCE_UNTIL_EVENT_ENDS" | "EVERY_LAUNCH";
export type EventAudience = "HOMEPAGE_ONLY" | "ALL_CUSTOMER_PAGES" | "MENU_ONLY";
export type EventPopupStyle = "DEFAULT" | "OVERLAY_BANNER_ALERT";
export type EventCtaTargetType = "NONE" | "CUSTOM_URL" | "MENU_ITEM" | "CATEGORY" | "RESERVATIONS" | "EVENT_PAGE";
export type EventCtaTheme = "GREEN" | "CREAM" | "ESPRESSO";

export interface EventAnalytics {
  impressions: number;
  uniqueImpressions: number;
  dismissals: number;
  ctaClicks: number;
}

export interface EventConfig {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  fullDescription?: string | null;
  category?: string | null;
  image: string | null;
  images?: string[];
  enabled: boolean; // legacy compat
  status?: EventStatus;
  eventType?: EventType;
  showOnHomepage: boolean;
  showOnSignature: boolean;
  showAsPopup?: boolean;
  showAsBanner?: boolean;
  audience?: EventAudience;
  popupPriority?: number;
  displayFrequency?: EventDisplayFrequency;
  displayDelaySeconds?: number;
  minIntervalMinutes?: number;
  reappearAfterDismiss?: boolean;
  recurringDay: number | null; // 0=Sun ... 6=Sat legacy
  recurringDays?: number[];
  startDate?: string | null;
  endDate?: string | null;
  publishAt?: string | null;
  unpublishAt?: string | null;
  timezone?: string | null;
  startTime: string | null; // HH:mm
  endTime: string | null; // HH:mm
  ctaLabel: string | null;
  ctaHref: string | null;
  ctaUrl?: string | null;
  popupStyle?: EventPopupStyle;
  ctaShowPill?: boolean;
  ctaTargetType?: EventCtaTargetType;
  ctaTargetValue?: string | null;
  ctaTheme?: EventCtaTheme;
  location?: string | null;
  featuredGames: string[];
  reservationEnabled: boolean;
  promotion: EventPromotion | null;
  displayOrder: number;
  analytics?: EventAnalytics;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicEvent extends EventConfig {
  isActiveToday: boolean;
  isEligiblePopup?: boolean;
}

export interface PricingQuoteItem {
  productId: string;
  quantity: number;
  unitPricePesewas: number;
  discountPesewas: number;
  finalUnitPricePesewas: number;
  lineTotalPesewas: number;
  appliedEventSlug: string | null;
}

export interface PricingQuote {
  items: PricingQuoteItem[];
  subtotalPesewas: number;
  discountTotalPesewas: number;
  totalPesewas: number;
  activeEventSlugs: string[];
}
