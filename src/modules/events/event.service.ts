import type { EventConfig, PricingQuote, PricingQuoteItem } from "@bijou/shared";
import { badRequest, conflict, notFound } from "../../utils/errors.js";
import { ProductModel } from "../products/product.model.js";
import { CategoryModel } from "../categories/category.model.js";
import { EventModel, type EventDocument } from "./event.model.js";

function toIso(v: Date | string | null | undefined) {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function normalizeStatus(doc: any): "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED" {
  if (doc.status) return doc.status;
  return doc.enabled ? "PUBLISHED" : "DRAFT";
}

function mapEvent(doc: EventDocument | any): EventConfig {
  const status = normalizeStatus(doc);
  const ctaHref = doc.ctaUrl ?? doc.ctaHref ?? null;
  return {
    id: doc._id.toString(),
    title: doc.title,
    slug: doc.slug,
    description: doc.description ?? null,
    fullDescription: doc.fullDescription ?? null,
    category: doc.category ?? null,
    image: doc.image ?? null,
    images: Array.isArray(doc.images) ? doc.images : [],
    enabled: status === "PUBLISHED",
    status,
    eventType: doc.eventType ?? (doc.recurringDay !== null || (doc.recurringDays?.length ?? 0) > 0 ? "RECURRING" : "ONE_TIME"),
    showOnHomepage: doc.showOnHomepage ?? true,
    showOnSignature: doc.showOnSignature ?? true,
    showAsPopup: !!doc.showAsPopup,
    showAsBanner: !!doc.showAsBanner,
    audience: doc.audience ?? "HOMEPAGE_ONLY",
    popupPriority: doc.popupPriority ?? 0,
    displayFrequency: doc.displayFrequency ?? "ONCE_PER_SESSION",
    displayDelaySeconds: doc.displayDelaySeconds ?? 2,
    minIntervalMinutes: doc.minIntervalMinutes ?? 0,
    reappearAfterDismiss: !!doc.reappearAfterDismiss,
    recurringDay: doc.recurringDay ?? null,
    recurringDays: Array.isArray(doc.recurringDays) && doc.recurringDays.length ? doc.recurringDays : (doc.recurringDay !== null && doc.recurringDay !== undefined ? [doc.recurringDay] : []),
    startDate: toIso(doc.startDate),
    endDate: toIso(doc.endDate),
    publishAt: toIso(doc.publishAt),
    unpublishAt: toIso(doc.unpublishAt),
    timezone: doc.timezone ?? "Africa/Accra",
    startTime: doc.startTime ?? null,
    endTime: doc.endTime ?? null,
    ctaLabel: doc.ctaLabel ?? null,
    ctaHref,
    ctaUrl: ctaHref,
    popupStyle: doc.popupStyle ?? "DEFAULT",
    ctaShowPill: doc.ctaShowPill ?? true,
    ctaTargetType: doc.ctaTargetType ?? "CUSTOM_URL",
    ctaTargetValue: doc.ctaTargetValue ?? null,
    ctaTheme: doc.ctaTheme ?? "GREEN",
    location: doc.location ?? null,
    featuredGames: doc.featuredGames ?? [],
    reservationEnabled: doc.reservationEnabled ?? false,
    promotion: doc.promotion
      ? {
          enabled: doc.promotion.enabled,
          discountType: doc.promotion.discountType,
          discountValue: doc.promotion.discountValue,
          appliesTo: doc.promotion.appliesTo,
          categorySlugs: doc.promotion.categorySlugs ?? [],
          productIds: doc.promotion.productIds ?? [],
          offerTitle: doc.promotion.offerTitle ?? null,
          offerDescription: doc.promotion.offerDescription ?? null,
          promoCode: doc.promotion.promoCode ?? null,
        }
      : null,
    displayOrder: doc.displayOrder ?? 0,
    analytics: {
      impressions: doc.analytics?.impressions ?? 0,
      uniqueImpressions: doc.analytics?.uniqueImpressions ?? 0,
      dismissals: doc.analytics?.dismissals ?? 0,
      ctaClicks: doc.analytics?.ctaClicks ?? 0,
    },
    createdBy: doc.createdBy ?? null,
    updatedBy: doc.updatedBy ?? null,
    createdAt: doc.createdAt?.toISOString?.() ?? new Date().toISOString(),
    updatedAt: doc.updatedAt?.toISOString?.() ?? new Date().toISOString(),
  };
}

function getZonedParts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
    weekday: "short",
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
    day: weekdayMap[get("weekday")] ?? date.getDay(),
  };
}

function inWindow(now: Date, start?: string | Date | null, end?: string | Date | null) {
  if (start) { const d = new Date(start); if (!Number.isNaN(d.getTime()) && now < d) return false; }
  if (end) { const d = new Date(end); if (!Number.isNaN(d.getTime()) && now > d) return false; }
  return true;
}

function isEventPublished(event: EventConfig, now = new Date()) {
  const status = event.status ?? (event.enabled ? "PUBLISHED" : "DRAFT");
  if (status === "ARCHIVED" || status === "DRAFT") return false;
  if (status === "SCHEDULED" && event.publishAt && now < new Date(event.publishAt)) return false;
  if (status !== "PUBLISHED" && status !== "SCHEDULED") return false;
  if (event.publishAt && now < new Date(event.publishAt)) return false;
  if (event.unpublishAt && now > new Date(event.unpublishAt)) return false;
  return true;
}

function isEventActiveAt(event: EventConfig, now = new Date()): boolean {
  if (!isEventPublished(event, now)) return false;
  const tz = event.timezone || "Africa/Accra";
  const zoned = getZonedParts(now, tz);
  if (event.eventType === "ONE_TIME") {
    if (event.startDate && zoned.date < event.startDate.slice(0, 10)) return false;
    if (event.endDate && zoned.date > event.endDate.slice(0, 10)) return false;
  }
  const recurringDays = event.recurringDays && event.recurringDays.length ? event.recurringDays : (event.recurringDay !== null ? [event.recurringDay] : []);
  if (event.eventType === "RECURRING" || recurringDays.length > 0) {
    if (recurringDays.length > 0 && !recurringDays.includes(zoned.day)) return false;
  }
  if (event.startTime && zoned.time < event.startTime) return false;
  if (event.endTime && zoned.time > event.endTime) return false;
  return true;
}

export async function listEvents() {
  const docs = await EventModel.find().sort({ displayOrder: 1, createdAt: -1 }).lean();
  return { events: docs.map((d) => mapEvent(d as any)) };
}

export async function listPublicEvents() {
  const docs = await EventModel.find({ status: { $in: ["PUBLISHED", "SCHEDULED"] } }).sort({ displayOrder: 1, createdAt: -1 }).lean();
  const now = new Date();
  const events = docs
    .map((d) => mapEvent(d as any))
    .filter((e) => isEventPublished(e, now) && e.showOnHomepage)
    .map((event) => ({ ...event, isActiveToday: isEventActiveAt(event, now) }));
  return { events };
}

export async function listSignatureEvents() {
  const docs = await EventModel.find({ status: { $in: ["PUBLISHED", "SCHEDULED"] } }).sort({ displayOrder: 1, createdAt: -1 }).lean();
  const now = new Date();
  const events = docs
    .map((d) => mapEvent(d as any))
    .filter((e) => isEventPublished(e, now) && e.showOnSignature)
    .map((event) => ({ ...event, isActiveToday: isEventActiveAt(event, now) }));
  return { events };
}

export async function listPublicPopupEvents(path?: string) {
  const docs = await EventModel.find({ status: { $in: ["PUBLISHED", "SCHEDULED"] }, showAsPopup: true }).sort({ popupPriority: -1, displayOrder: 1, createdAt: -1 }).lean();
  const now = new Date();
  const isHomepage = !path || path === "/" || path === "";
  const isMenu = typeof path === "string" && (path === "/menu" || path.startsWith("/menu?") || path.startsWith("/menu/"));
  const events = docs
    .map((d) => mapEvent(d as any))
    .filter((e) => isEventPublished(e, now) && isEventActiveAt(e, now))
    .filter((e) => e.showAsPopup)
    .filter((e) => {
      const aud = (e.audience as string) || "HOMEPAGE_ONLY";
      if (aud === "ALL_CUSTOMER_PAGES") return true;
      if (aud === "MENU_ONLY") return isMenu;
      return isHomepage; // HOMEPAGE_ONLY
    });
  return { events };
}

export async function getEventById(id: string) {
  const doc = await EventModel.findById(id);
  if (!doc) throw notFound("Event not found");
  return { event: mapEvent(doc) };
}

function normalizeEventInput(input: any, actorId?: string | null) {
  const data: any = { ...input };
  if (data.ctaUrl && !data.ctaHref) data.ctaHref = data.ctaUrl;
  if (data.ctaHref && !data.ctaUrl) data.ctaUrl = data.ctaHref;
  if (data.recurringDay !== null && data.recurringDay !== undefined && (!Array.isArray(data.recurringDays) || data.recurringDays.length === 0)) {
    data.recurringDays = [data.recurringDay];
  }
  if (Array.isArray(data.recurringDays) && data.recurringDays.length > 0 && (data.recurringDay === null || data.recurringDay === undefined)) {
    data.recurringDay = data.recurringDays[0];
  }
  // status/enabled sync for backward compat
  if (data.status === "PUBLISHED") data.enabled = true;
  if (data.status && data.status !== "PUBLISHED") data.enabled = false;
  if (data.enabled === true && !data.status) data.status = "PUBLISHED";
  // date parsing
  for (const k of ["startDate","endDate","publishAt","unpublishAt"]) {
    if (data[k] === "" || data[k] === undefined) continue;
    if (data[k] === null) { data[k] = null; continue; }
    const d = new Date(data[k]);
    if (Number.isNaN(d.getTime())) throw badRequest(`Invalid ${k}`);
    data[k] = d;
  }
  if (data.startDate && data.endDate && data.endDate < data.startDate) throw badRequest("endDate must be after startDate");
  if (data.publishAt && data.unpublishAt && data.unpublishAt < data.publishAt) throw badRequest("unpublishAt must be after publishAt");
  if (data.eventType === "RECURRING" && (!data.recurringDays || data.recurringDays.length === 0) && data.recurringDay === null) {
    // allow, but not ideal; keep flexible
  }
  if (actorId) data.updatedBy = actorId;
  return data;
}

export async function createEvent(input: any, actorId?: string | null) {
  const existing = await EventModel.findOne({ slug: input.slug });
  if (existing) throw conflict("Event slug already exists");
  const data = normalizeEventInput(input, actorId);
  if (actorId) data.createdBy = actorId;
  const doc = await EventModel.create(data);
  return { event: mapEvent(doc) };
}

export async function updateEvent(id: string, input: any, actorId?: string | null) {
  if (input.slug) {
    const existing = await EventModel.findOne({ slug: input.slug, _id: { $ne: id } });
    if (existing) throw conflict("Event slug already exists");
  }
  const data = normalizeEventInput(input, actorId);
  const doc = await EventModel.findByIdAndUpdate(id, data, { new: true, runValidators: true });
  if (!doc) throw notFound("Event not found");
  return { event: mapEvent(doc) };
}

export async function deleteEvent(id: string) {
  const doc = await EventModel.findByIdAndDelete(id);
  if (!doc) throw notFound("Event not found");
  return { ok: true };
}

export async function duplicateEvent(id: string, actorId?: string | null) {
  const src = await EventModel.findById(id).lean();
  if (!src) throw notFound("Event not found");
  const copy: any = { ...src };
  delete copy._id; delete copy.createdAt; delete copy.updatedAt; delete copy.__v;
  copy.title = `${copy.title} (Copy)`;
  copy.slug = `${copy.slug}-copy-${Date.now().toString().slice(-5)}`;
  copy.status = "DRAFT";
  copy.enabled = false;
  copy.analytics = { impressions: 0, uniqueImpressions: 0, dismissals: 0, ctaClicks: 0 };
  copy.createdBy = actorId || null;
  copy.updatedBy = actorId || null;
  const doc = await EventModel.create(copy);
  return { event: mapEvent(doc) };
}

export async function trackEventImpression(id: string, unique = false) {
  const inc: any = { "analytics.impressions": 1 };
  if (unique) inc["analytics.uniqueImpressions"] = 1;
  const doc = await EventModel.findByIdAndUpdate(id, { $inc: inc }, { new: true }).lean();
  if (!doc) throw notFound("Event not found");
  return { ok: true };
}

export async function trackEventDismissal(id: string) {
  const doc = await EventModel.findByIdAndUpdate(id, { $inc: { "analytics.dismissals": 1 } }, { new: true }).lean();
  if (!doc) throw notFound("Event not found");
  return { ok: true };
}

export async function trackEventCtaClick(id: string) {
  const doc = await EventModel.findByIdAndUpdate(id, { $inc: { "analytics.ctaClicks": 1 } }, { new: true }).lean();
  if (!doc) throw notFound("Event not found");
  return { ok: true };
}

export async function getEventStats() {
  const docs = await EventModel.find().lean();
  const now = new Date();
  let total = 0, published = 0, scheduled = 0, draft = 0, archived = 0, impressions = 0, clicks = 0;
  for (const d of docs) {
    total++;
    const ev = mapEvent(d as any);
    const status = ev.status;
    if (status === "PUBLISHED" && isEventPublished(ev, now)) published++;
    else if (status === "SCHEDULED") scheduled++;
    else if (status === "DRAFT") draft++;
    else if (status === "ARCHIVED") archived++;
    impressions += ev.analytics?.impressions ?? 0;
    clicks += ev.analytics?.ctaClicks ?? 0;
  }
  return { stats: { total, published, scheduled, draft, archived, impressions, ctaClicks: clicks } };
}

// ---- Existing pricing quote logic (preserved) ----

type QuoteInputItem = { productId: string; quantity: number; selectedOptionIds?: string[] };

function computeDiscount(unitPricePesewas: number, promotion: NonNullable<EventConfig["promotion"]>) {
  if (!promotion.enabled || promotion.discountValue <= 0) return 0;
  if (promotion.discountType === "PERCENT") {
    const pct = Math.min(100, promotion.discountValue);
    return Math.round((unitPricePesewas * pct) / 100);
  }
  return Math.min(unitPricePesewas, promotion.discountValue);
}

function promotionApplies(promotion: NonNullable<EventConfig["promotion"]>, productId: string, categorySlug: string | null) {
  if (!promotion.enabled) return false;
  if (promotion.appliesTo === "ALL") return true;
  if (promotion.appliesTo === "PRODUCT") return promotion.productIds.includes(productId);
  if (promotion.appliesTo === "CATEGORY") return !!categorySlug && promotion.categorySlugs.includes(categorySlug);
  return false;
}

export async function quotePricing(items: QuoteInputItem[], now = new Date()): Promise<PricingQuote> {
  const productIds = [...new Set(items.map((i) => i.productId))];
  const products = await ProductModel.find({ _id: { $in: productIds } }).lean();
  const productMap = new Map(products.map((p: any) => [p._id.toString(), p]));

  const categoryIds = [...new Set(products.map((p: any) => p.categoryId?.toString()).filter(Boolean))];
  const categories = categoryIds.length ? await CategoryModel.find({ _id: { $in: categoryIds } }).lean() : [];
  const categorySlugById = new Map(categories.map((c: any) => [c._id.toString(), c.slug as string]));

  const eventDocs = await EventModel.find({ status: { $in: ["PUBLISHED", "SCHEDULED"] } }).lean();
  const activeEvents = eventDocs
    .map((d) => mapEvent(d as any))
    .filter((e) => isEventActiveAt(e, now) && e.promotion?.enabled);

  const quoteItems: PricingQuoteItem[] = [];
  let subtotal = 0;
  let discountTotal = 0;
  const activeEventSlugs = new Set<string>();

  for (const item of items) {
    const product: any = productMap.get(item.productId);
    if (!product) throw badRequest(`Product not found: ${item.productId}`);
    if (product.availability !== "AVAILABLE") throw badRequest(`${product.name} is unavailable`);

    const selectedOptionIds = new Set(item.selectedOptionIds ?? []);
    let optionDelta = 0;
    for (const group of product.customizationGroups ?? []) {
      for (const opt of group.options ?? []) {
        if (selectedOptionIds.has(opt.id)) optionDelta += opt.priceDeltaPesewas || 0;
      }
    }

    const baseUnit = (product.pricePesewas as number) + optionDelta;
    const categorySlug = categorySlugById.get(product.categoryId?.toString()) ?? null;

    let bestDiscount = 0;
    let appliedEventSlug: string | null = null;
    for (const event of activeEvents) {
      const promo = event.promotion!;
      if (!promotionApplies(promo, item.productId, categorySlug)) continue;
      const discount = computeDiscount(baseUnit, promo);
      if (discount > bestDiscount) {
        bestDiscount = discount;
        appliedEventSlug = event.slug;
      }
    }

    if (appliedEventSlug) activeEventSlugs.add(appliedEventSlug);
    const finalUnit = Math.max(0, baseUnit - bestDiscount);
    const lineTotal = finalUnit * item.quantity;
    subtotal += baseUnit * item.quantity;
    discountTotal += bestDiscount * item.quantity;

    quoteItems.push({
      productId: item.productId,
      quantity: item.quantity,
      unitPricePesewas: baseUnit,
      discountPesewas: bestDiscount,
      finalUnitPricePesewas: finalUnit,
      lineTotalPesewas: lineTotal,
      appliedEventSlug,
    });
  }

  return {
    items: quoteItems,
    subtotalPesewas: subtotal,
    discountTotalPesewas: discountTotal,
    totalPesewas: Math.max(0, subtotal - discountTotal),
    activeEventSlugs: [...activeEventSlugs],
  };
}
