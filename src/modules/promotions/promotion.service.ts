import crypto from "node:crypto";
import mongoose, { type ClientSession } from "mongoose";
import {
  FULFILMENT_TYPES,
  PROMOTION_STATUSES,
  type CreateCheckoutInput,
  type Promotion as PromotionDto,
  type PromotionAnalytics,
  type PromotionRedemption as PromotionRedemptionDto,
  type PromotionValidationResult,
} from "@bijou/shared";
import { badRequest, conflict, notFound } from "../../utils/errors.js";
import { ProductModel } from "../products/product.model.js";
import { CategoryModel } from "../categories/category.model.js";
import { OrderModel } from "../orders/order.model.js";
import { PromotionModel, type PromotionDocument } from "./promotion.model.js";
import { PromotionRedemptionModel, type PromotionRedemptionDocument } from "./promotion-redemption.model.js";

const RESERVATION_MINUTES = Math.max(5, Number(process.env.PROMOTION_RESERVATION_MINUTES || 30));

export function reservationExpiryDate(now = new Date()) {
  return new Date(now.getTime() + RESERVATION_MINUTES * 60_000);
}

function toId(v: unknown) {
  return typeof v === "string" ? v : (v as any)?.toString?.() ?? String(v);
}

export function mapPromotion(doc: PromotionDocument): PromotionDto {
  return {
    id: doc._id.toString(),
    name: doc.name,
    code: doc.code ?? null,
    description: doc.description ?? null,
    bannerImage: doc.bannerImage ?? null,
    discountType: doc.discountType,
    discountValue: doc.discountValue,
    maxDiscountPesewas: doc.maxDiscountPesewas ?? null,
    minSubtotalPesewas: doc.minSubtotalPesewas ?? 0,
    scope: doc.scope,
    eligibleProductIds: (doc.eligibleProductIds ?? []).map(toId),
    eligibleCategorySlugs: doc.eligibleCategorySlugs ?? [],
    excludedProductIds: (doc.excludedProductIds ?? []).map(toId),
    startsAt: doc.startsAt ? doc.startsAt.toISOString() : null,
    endsAt: doc.endsAt ? doc.endsAt.toISOString() : null,
    maxRedemptions: doc.maxRedemptions ?? null,
    maxRedemptionsPerCustomer: doc.maxRedemptionsPerCustomer ?? null,
    newCustomersOnly: !!doc.newCustomersOnly,
    firstOrderOnly: !!doc.firstOrderOnly,
    fulfilmentType: doc.fulfilmentType,
    isAutomatic: !!doc.isAutomatic,
    canCombineWithOtherPromotions: !!doc.canCombineWithOtherPromotions,
    canCombineWithEventDiscounts: !!doc.canCombineWithEventDiscounts,
    status: doc.status,
    usageCount: doc.usageCount ?? 0,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function mapRedemption(doc: PromotionRedemptionDocument): PromotionRedemptionDto {
  const promo: any = (doc as any).promotionId;
  return {
    id: doc._id.toString(),
    promotionId: typeof promo === "object" && promo?._id ? promo._id.toString() : toId(doc.promotionId),
    promotionName: typeof promo === "object" ? promo?.name ?? null : null,
    promotionCode: typeof promo === "object" ? promo?.code ?? null : null,
    customerId: doc.customerId ? doc.customerId.toString() : null,
    orderId: doc.orderId ? doc.orderId.toString() : null,
    orderReference: doc.orderReference ?? null,
    codeUsed: doc.codeUsed ?? null,
    discountPesewas: doc.discountPesewas,
    status: doc.status,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function normalizeCode(code?: string | null) {
  const v = String(code ?? "").trim().toUpperCase();
  return v || null;
}

function isWithinSchedule(promo: PromotionDocument, now: Date) {
  if (promo.startsAt && now < promo.startsAt) return false;
  if (promo.endsAt && now > promo.endsAt) return false;
  return true;
}

function activeReservationFilter(now: Date) {
  const cutoff = new Date(now.getTime() - RESERVATION_MINUTES * 60_000);
  return {
    $or: [
      { status: "APPLIED" },
      { status: "RESERVED", reservedAt: { $gte: cutoff } },
    ],
  };
}

export async function expireStaleReservations(now = new Date(), session?: ClientSession) {
  const cutoff = new Date(now.getTime() - RESERVATION_MINUTES * 60_000);
  await PromotionRedemptionModel.updateMany(
    { status: "RESERVED", reservedAt: { $lt: cutoff } },
    { $set: { status: "RELEASED", releasedAt: now, releaseReason: "RESERVATION_EXPIRED" } },
    { session },
  );
}

async function countActiveRedemptions(promotionId: string, now: Date, session?: ClientSession) {
  return PromotionRedemptionModel.countDocuments({ promotionId, ...activeReservationFilter(now) }, { session });
}

async function countActiveCustomerRedemptions(promotionId: string, customerId: string, now: Date, session?: ClientSession) {
  return PromotionRedemptionModel.countDocuments({ promotionId, customerId, ...activeReservationFilter(now) }, { session });
}

async function hasPriorSuccessfulOrder(customerId: string, session?: ClientSession) {
  const existing = await OrderModel.findOne(
    { userId: customerId, "payment.status": "SUCCESS" },
    { _id: 1 },
    { session },
  ).lean();
  return !!existing;
}

type PricedItemLike = {
  productId: string;
  categorySlug: string | null;
  quantity: number;
  unitPricePesewas: number;
  finalLineTotalPesewas: number; // after event discount
  lineTotalPesewas: number;
};

export function computePromotionDiscount(args: {
  promo: PromotionDocument;
  fulfilmentType: "DELIVERY" | "PICKUP";
  items: PricedItemLike[];
  deliveryFeePesewas: number;
}) {
  const { promo, fulfilmentType, items, deliveryFeePesewas } = args;
  if (promo.discountType === "FREE_DELIVERY") {
    if (fulfilmentType !== FULFILMENT_TYPES.DELIVERY) return { discountPesewas: 0, deliveryDiscountPesewas: 0, eligibleSubtotalPesewas: 0 };
    return { discountPesewas: deliveryFeePesewas, deliveryDiscountPesewas: deliveryFeePesewas, eligibleSubtotalPesewas: 0 };
  }

  const excluded = new Set((promo.excludedProductIds ?? []).map(toId));
  const eligibleProducts = new Set((promo.eligibleProductIds ?? []).map(toId));
  const eligibleCategories = new Set((promo.eligibleCategorySlugs ?? []).map((s) => String(s).toLowerCase()));

  const eligibleItems = items.filter((item) => {
    if (excluded.has(item.productId)) return false;
    if (promo.scope === "PRODUCT") return eligibleProducts.has(item.productId);
    if (promo.scope === "CATEGORY") return !!item.categorySlug && eligibleCategories.has(item.categorySlug.toLowerCase());
    return true;
  });

  const eligibleSubtotalPesewas = eligibleItems.reduce((sum, i) => sum + Math.max(0, i.finalLineTotalPesewas), 0);
  if (eligibleSubtotalPesewas <= 0) return { discountPesewas: 0, deliveryDiscountPesewas: 0, eligibleSubtotalPesewas: 0 };

  let discountPesewas = 0;
  if (promo.discountType === "PERCENTAGE") {
    discountPesewas = Math.round((eligibleSubtotalPesewas * promo.discountValue) / 100);
  } else if (promo.discountType === "FIXED_AMOUNT") {
    discountPesewas = promo.discountValue;
  }

  if (promo.maxDiscountPesewas !== null && promo.maxDiscountPesewas !== undefined) {
    discountPesewas = Math.min(discountPesewas, Math.max(0, promo.maxDiscountPesewas));
  }
  discountPesewas = Math.max(0, Math.min(discountPesewas, eligibleSubtotalPesewas));
  return { discountPesewas, deliveryDiscountPesewas: 0, eligibleSubtotalPesewas };
}


export interface PromotionValidationContext {
  code?: string | null;
  promotionId?: string | null;
  fulfilmentType: "DELIVERY" | "PICKUP";
  items: PricedItemLike[];
  subtotalPesewas: number;
  deliveryFeePesewas: number;
  userId?: string | null;
  now?: Date;
}

async function findPromotionForContext(ctx: PromotionValidationContext, session?: ClientSession) {
  const now = ctx.now ?? new Date();
  const code = normalizeCode(ctx.code);
  let promo: PromotionDocument | null = null;
  if (ctx.promotionId) {
    if (mongoose.isValidObjectId(ctx.promotionId)) promo = await PromotionModel.findById(ctx.promotionId, null, { session });
  } else if (code) {
    promo = await PromotionModel.findOne({ code, archivedAt: null }, null, { session }).sort({ updatedAt: -1 });
  }
  return { promo, now, code };
}

export async function validatePromotionForPricing(ctx: PromotionValidationContext, session?: ClientSession): Promise<PromotionValidationResult & { promoDoc?: PromotionDocument; eligibleSubtotalPesewas?: number }> {
  await expireStaleReservations(ctx.now ?? new Date(), session);
  const { promo, now, code } = await findPromotionForContext(ctx, session);
  if (!promo) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion not found." };
  if (promo.archivedAt || promo.status === "ARCHIVED") return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion is not available." };
  if (promo.status === "DISABLED" || promo.status === "DRAFT") return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion is not active." };
  if (promo.status === "EXPIRED" || (promo.endsAt && now > promo.endsAt)) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion has expired." };
  if (promo.status === "SCHEDULED" || (promo.startsAt && now < promo.startsAt)) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion is not active yet." };
  if (!isWithinSchedule(promo, now)) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion is not currently active." };
  if (code && promo.code !== code) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promo code is invalid." };
  if (!promo.isAutomatic && !code && !ctx.promotionId) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promo code is required." };

  if (promo.fulfilmentType !== "ALL" && promo.fulfilmentType !== ctx.fulfilmentType) {
    return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion is not eligible for this fulfilment type." };
  }
  if (ctx.subtotalPesewas < (promo.minSubtotalPesewas ?? 0)) {
    return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Order subtotal does not meet the promotion minimum." };
  }

  // Event stacking: if any item has event discount and promo disallows combining, reject
  if (!promo.canCombineWithEventDiscounts) {
    const hasEventDiscount = ctx.items.some((i) => i.finalLineTotalPesewas < i.lineTotalPesewas);
    if (hasEventDiscount) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion cannot be combined with event discounts." };
  }

  const userId = ctx.userId ?? null;
  if (promo.newCustomersOnly || promo.firstOrderOnly) {
    if (!userId) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Sign in is required for this promotion." };
    const hadSuccess = await hasPriorSuccessfulOrder(userId, session);
    if (hadSuccess) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion is only available for first-time customers." };
  }

  if (promo.maxRedemptions !== null && promo.maxRedemptions !== undefined) {
    const active = await countActiveRedemptions(promo._id.toString(), now, session);
    if (active >= promo.maxRedemptions) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion redemption limit has been reached." };
  }
  if (userId && promo.maxRedemptionsPerCustomer !== null && promo.maxRedemptionsPerCustomer !== undefined) {
    const active = await countActiveCustomerRedemptions(promo._id.toString(), userId, now, session);
    if (active >= promo.maxRedemptionsPerCustomer) return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "You have reached the redemption limit for this promotion." };
  }

  const computed = computePromotionDiscount({ promo, fulfilmentType: ctx.fulfilmentType, items: ctx.items, deliveryFeePesewas: ctx.deliveryFeePesewas });
  if (computed.discountPesewas <= 0) {
    return { valid: false, discountPesewas: 0, deliveryDiscountPesewas: 0, message: "Promotion does not apply to the selected items." };
  }

  return {
    valid: true,
    promoDoc: promo,
    eligibleSubtotalPesewas: computed.eligibleSubtotalPesewas,
    promotion: {
      id: promo._id.toString(),
      name: promo.name,
      code: promo.code ?? null,
      discountType: promo.discountType,
      discountValue: promo.discountValue,
      maxDiscountPesewas: promo.maxDiscountPesewas ?? null,
      scope: promo.scope,
      isAutomatic: !!promo.isAutomatic,
    },
    discountPesewas: computed.discountPesewas,
    deliveryDiscountPesewas: computed.deliveryDiscountPesewas,
    message: "Promotion applied.",
  };
}

export async function validatePromotionPublic(input: {
  code?: string;
  promotionId?: string;
  items: Array<{ productId: string; quantity: number; selectedOptionIds: string[] }>;
  fulfilmentType: "DELIVERY" | "PICKUP";
  userId?: string | null;
}) {
  const priced = await priceItemsForPromotion(input.items, input.fulfilmentType);
  const result = await validatePromotionForPricing({
    code: input.code,
    promotionId: input.promotionId,
    fulfilmentType: input.fulfilmentType,
    items: priced.items,
    subtotalPesewas: priced.subtotalPesewas,
    deliveryFeePesewas: priced.deliveryFeePesewas,
    userId: input.userId ?? null,
  });
  return {
    valid: result.valid,
    promotion: result.promotion,
    discountPesewas: result.discountPesewas,
    deliveryDiscountPesewas: result.deliveryDiscountPesewas,
    message: result.message,
  };
}


async function getActiveEvents(now: Date) {
  const EventModel = mongoose.models.Event as any;
  if (!EventModel) return [];
  return EventModel.find({ enabled: true, "promotion.enabled": true }).lean();
}

function promotionApplies(promo: any, productId: string, categorySlug: string | null) {
  if (!promo?.enabled) return false;
  if (promo.appliesTo === "ALL") return true;
  if (promo.appliesTo === "PRODUCT") return (promo.productIds ?? []).some((id: any) => id.toString() === productId);
  if (promo.appliesTo === "CATEGORY") return !!categorySlug && (promo.categorySlugs ?? []).includes(categorySlug);
  return false;
}

function computeEventDiscount(unitPricePesewas: number, promo: any) {
  if (!promo?.enabled) return 0;
  if (promo.discountType === "PERCENT") return Math.round(unitPricePesewas * (Number(promo.discountValue || 0) / 100));
  if (promo.discountType === "FIXED_PESAWAS") return Math.min(unitPricePesewas, Math.max(0, Number(promo.discountValue || 0)));
  return 0;
}

export async function priceItemsForPromotion(items: Array<{ productId: string; quantity: number; selectedOptionIds: string[] }>, fulfilmentType: "DELIVERY" | "PICKUP") {
  if (!items.length) throw badRequest("No items to price");
  const ids = items.map((i) => i.productId);
  const products = await ProductModel.find({ _id: { $in: ids } }).lean();
  const map = new Map(products.map((p) => [p._id.toString(), p]));
  const categoryIds = [...new Set(products.map((p) => p.categoryId?.toString()).filter(Boolean))] as string[];
  const categories = categoryIds.length ? await CategoryModel.find({ _id: { $in: categoryIds } }, { slug: 1 }).lean() : [];
  const categorySlugById = new Map(categories.map((c) => [c._id.toString(), c.slug]));
  const now = new Date();
  const activeEvents = await getActiveEvents(now);

  let subtotalPesewas = 0;
  const pricedItems: PricedItemLike[] = [];

  for (const item of items) {
    const product: any = map.get(item.productId);
    if (!product) throw badRequest("One or more products are unavailable");
    if (product.isArchived || product.availability !== "AVAILABLE") throw badRequest(`${product.name} is currently unavailable`);

    const selectedIds = Array.from(new Set(item.selectedOptionIds ?? []));
    let customizationTotalPesewas = 0;
    for (const group of product.customizationGroups ?? []) {
      const groupOptions = group.options ?? [];
      const selectedInGroup = selectedIds.filter((id) => groupOptions.some((o: any) => o.id === id));
      const min = Number(group.minSelectable ?? 0);
      const maxRaw = Number(group.maxSelectable ?? (group.type === "SINGLE" ? 1 : groupOptions.length));
      const max = Math.max(min, Math.max(1, maxRaw));
      if (group.required && selectedInGroup.length < Math.max(1, min)) throw badRequest(`${product.name}: please select required options for ${group.name}`);
      if (selectedInGroup.length < min) throw badRequest(`${product.name}: select at least ${min} option(s) for ${group.name}`);
      if (selectedInGroup.length > max) throw badRequest(`${product.name}: select at most ${max} option(s) for ${group.name}`);
      for (const id of selectedInGroup) {
        const opt = groupOptions.find((o: any) => o.id === id);
        if (opt) customizationTotalPesewas += Number(opt.priceDeltaPesewas || 0);
      }
    }
    const knownIds = new Set<string>();
    for (const group of product.customizationGroups ?? []) for (const opt of group.options ?? []) knownIds.add(opt.id);
    for (const id of selectedIds) if (!knownIds.has(id)) throw badRequest(`${product.name}: invalid customization option`);

    const basePricePesewas = Number(product.pricePesewas);
    const unitPricePesewas = basePricePesewas + customizationTotalPesewas;
    const categorySlug = categorySlugById.get(product.categoryId?.toString()) ?? null;
    let bestDiscount = 0;
    for (const event of activeEvents) {
      const promo = (event as any).promotion;
      if (!promotionApplies(promo, item.productId, categorySlug)) continue;
      const discount = computeEventDiscount(unitPricePesewas, promo);
      if (discount > bestDiscount) bestDiscount = discount;
    }
    const finalUnit = Math.max(0, unitPricePesewas - bestDiscount);
    const lineTotalPesewas = unitPricePesewas * item.quantity;
    const finalLineTotalPesewas = finalUnit * item.quantity;
    subtotalPesewas += lineTotalPesewas;
    pricedItems.push({ productId: item.productId, categorySlug, quantity: item.quantity, unitPricePesewas, finalLineTotalPesewas, lineTotalPesewas });
  }

  const settings = await mongoose.models.BusinessSettings?.findOne({ key: "default" }).lean();
  const deliveryFeePesewas = fulfilmentType === FULFILMENT_TYPES.DELIVERY ? Math.max(0, Number((settings as any)?.delivery?.baseFeePesewas || 0)) : 0;
  return { items: pricedItems, subtotalPesewas, deliveryFeePesewas };
}


export interface CheckoutPromotionApplyResult {
  promotion: {
    promotionId: any;
    name: string;
    code: string | null;
    discountType: "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_DELIVERY";
    discountValue: number;
    discountPesewas: number;
    deliveryDiscountPesewas: number;
  };
  redemptionId: any;
}

async function runInTransaction<T>(fn: (session: ClientSession | undefined) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err: any) {
    // Fallback for standalone Mongo (no transactions)
    const msg = String(err?.message || "");
    if (msg.includes("Transaction numbers are only allowed") || msg.includes("replica set") || msg.includes("mongos")) {
      return fn(undefined);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function reservePromotionForCheckout(args: {
  code?: string | null;
  promotionId?: string | null;
  userId?: string | null;
  paymentReference: string;
  orderId: string;
  orderReference: string;
  fulfilmentType: "DELIVERY" | "PICKUP";
  items: PricedItemLike[];
  subtotalPesewas: number;
  deliveryFeePesewas: number;
  now?: Date;
}): Promise<CheckoutPromotionApplyResult | null> {
  const code = normalizeCode(args.code);
  const promotionId = args.promotionId ?? null;
  if (!code && !promotionId) return null;
  const now = args.now ?? new Date();

  return runInTransaction(async (session) => {
    await expireStaleReservations(now, session);
    const validation = await validatePromotionForPricing({
      code: code ?? undefined,
      promotionId: promotionId ?? undefined,
      fulfilmentType: args.fulfilmentType,
      items: args.items,
      subtotalPesewas: args.subtotalPesewas,
      deliveryFeePesewas: args.deliveryFeePesewas,
      userId: args.userId ?? null,
      now,
    }, session);

    if (!validation.valid || !validation.promoDoc) {
      throw badRequest(validation.message || "Promo code is invalid");
    }
    const promo = validation.promoDoc;

    // Concurrency guard: re-check limits inside transaction
    if (promo.maxRedemptions !== null && promo.maxRedemptions !== undefined) {
      const active = await countActiveRedemptions(promo._id.toString(), now, session);
      if (active >= promo.maxRedemptions) throw conflict("Promotion redemption limit has been reached");
    }
    if (args.userId && promo.maxRedemptionsPerCustomer !== null && promo.maxRedemptionsPerCustomer !== undefined) {
      const active = await countActiveCustomerRedemptions(promo._id.toString(), args.userId, now, session);
      if (active >= promo.maxRedemptionsPerCustomer) throw conflict("You have reached the redemption limit for this promotion");
    }

    // Prevent duplicate reservation for same payment reference
    const existing = await PromotionRedemptionModel.findOne({ paymentReference: args.paymentReference, promotionId: promo._id }, null, { session });
    if (existing) {
      if (existing.status === "RESERVED" || existing.status === "APPLIED") {
        return {
          promotion: {
            promotionId: promo._id,
            name: promo.name,
            code: promo.code ?? null,
            discountType: promo.discountType,
            discountValue: promo.discountValue,
            discountPesewas: existing.discountPesewas,
            deliveryDiscountPesewas: existing.deliveryDiscountPesewas,
          },
          redemptionId: existing._id,
        };
      }
      // if released/failed, allow re-reserve by updating
      existing.status = "RESERVED";
      existing.customerId = args.userId ? new mongoose.Types.ObjectId(args.userId) : null;
      existing.orderId = new mongoose.Types.ObjectId(args.orderId);
      existing.orderReference = args.orderReference;
      existing.codeUsed = code ?? promo.code ?? null;
      existing.discountPesewas = validation.discountPesewas;
      existing.deliveryDiscountPesewas = validation.deliveryDiscountPesewas;
      existing.reservedAt = now;
      existing.finalizedAt = null;
      existing.releasedAt = null;
      existing.releaseReason = null;
      await existing.save({ session });
      return {
        promotion: {
          promotionId: promo._id,
          name: promo.name,
          code: promo.code ?? null,
          discountType: promo.discountType,
          discountValue: promo.discountValue,
          discountPesewas: validation.discountPesewas,
          deliveryDiscountPesewas: validation.deliveryDiscountPesewas,
        },
        redemptionId: existing._id,
      };
    }

    const redemption = await PromotionRedemptionModel.create([{
      promotionId: promo._id,
      customerId: args.userId ? new mongoose.Types.ObjectId(args.userId) : null,
      orderId: new mongoose.Types.ObjectId(args.orderId),
      orderReference: args.orderReference,
      paymentReference: args.paymentReference,
      codeUsed: code ?? promo.code ?? null,
      discountPesewas: validation.discountPesewas,
      deliveryDiscountPesewas: validation.deliveryDiscountPesewas,
      status: "RESERVED",
      reservedAt: now,
    }], { session });

    return {
      promotion: {
        promotionId: promo._id,
        name: promo.name,
        code: promo.code ?? null,
        discountType: promo.discountType,
        discountValue: promo.discountValue,
        discountPesewas: validation.discountPesewas,
        deliveryDiscountPesewas: validation.deliveryDiscountPesewas,
      },
      redemptionId: redemption[0]._id,
    };
  });
}


export async function finalizePromotionForPaymentReference(paymentReference: string, now = new Date()) {
  await expireStaleReservations(now);
  const redemption = await PromotionRedemptionModel.findOne({ paymentReference, status: { $in: ["RESERVED", "APPLIED"] } });
  if (!redemption) return null;
  if (redemption.status === "APPLIED") return redemption;

  const updated = await PromotionRedemptionModel.findOneAndUpdate(
    { _id: redemption._id, status: "RESERVED" },
    { $set: { status: "APPLIED", finalizedAt: now, releaseReason: null, releasedAt: null } },
    { new: true },
  );
  if (updated) {
    await PromotionModel.updateOne({ _id: updated.promotionId }, { $inc: { usageCount: 1 } });
    return updated;
  }
  return PromotionRedemptionModel.findById(redemption._id);
}

export async function releasePromotionForPaymentReference(paymentReference: string, reason: "PAYMENT_FAILED" | "PAYMENT_ABANDONED" | "CHECKOUT_FAILED" | "RESERVATION_EXPIRED" | "RETRY_REPLACED" | "RETRY_INIT_FAILED" = "PAYMENT_FAILED", now = new Date()) {
  const redemption = await PromotionRedemptionModel.findOne({ paymentReference, status: "RESERVED" });
  if (!redemption) return null;
  redemption.status = reason === "PAYMENT_FAILED" ? "FAILED" : "RELEASED";
  redemption.releasedAt = now;
  redemption.releaseReason = reason;
  await redemption.save();
  return redemption;
}

// ---------- Admin CRUD ----------

function normalizePromotionInput(input: any) {
  const code = normalizeCode(input.code);
  return {
    name: String(input.name).trim(),
    code: input.isAutomatic ? (code ?? null) : code,
    description: input.description?.trim() || null,
    bannerImage: input.bannerImage?.trim() || null,
    discountType: input.discountType,
    discountValue: Number(input.discountValue),
    maxDiscountPesewas: input.maxDiscountPesewas === null || input.maxDiscountPesewas === undefined || input.maxDiscountPesewas === "" ? null : Number(input.maxDiscountPesewas),
    minSubtotalPesewas: Math.max(0, Number(input.minSubtotalPesewas ?? 0)),
    scope: input.scope ?? "ORDER",
    eligibleProductIds: Array.isArray(input.eligibleProductIds) ? input.eligibleProductIds.filter(Boolean) : [],
    eligibleCategorySlugs: Array.isArray(input.eligibleCategorySlugs) ? input.eligibleCategorySlugs.map((s: string) => String(s).trim()).filter(Boolean) : [],
    excludedProductIds: Array.isArray(input.excludedProductIds) ? input.excludedProductIds.filter(Boolean) : [],
    startsAt: input.startsAt ? new Date(input.startsAt) : null,
    endsAt: input.endsAt ? new Date(input.endsAt) : null,
    maxRedemptions: input.maxRedemptions === null || input.maxRedemptions === undefined || input.maxRedemptions === "" ? null : Number(input.maxRedemptions),
    maxRedemptionsPerCustomer: input.maxRedemptionsPerCustomer === null || input.maxRedemptionsPerCustomer === undefined || input.maxRedemptionsPerCustomer === "" ? null : Number(input.maxRedemptionsPerCustomer),
    newCustomersOnly: !!input.newCustomersOnly,
    firstOrderOnly: !!input.firstOrderOnly,
    fulfilmentType: input.fulfilmentType ?? "ALL",
    isAutomatic: !!input.isAutomatic,
    canCombineWithOtherPromotions: !!input.canCombineWithOtherPromotions,
    canCombineWithEventDiscounts: input.canCombineWithEventDiscounts === undefined ? true : !!input.canCombineWithEventDiscounts,
    status: input.status ?? "DRAFT",
  };
}

async function assertRefs(input: any) {
  if (input.scope === "PRODUCT") {
    const count = await ProductModel.countDocuments({ _id: { $in: input.eligibleProductIds } });
    if (count !== input.eligibleProductIds.length) throw badRequest("One or more eligible products are invalid");
  }
  if (input.scope === "CATEGORY") {
    const count = await CategoryModel.countDocuments({ slug: { $in: input.eligibleCategorySlugs } });
    if (count !== input.eligibleCategorySlugs.length) throw badRequest("One or more eligible categories are invalid");
  }
  if (input.excludedProductIds?.length) {
    const count = await ProductModel.countDocuments({ _id: { $in: input.excludedProductIds } });
    if (count !== input.excludedProductIds.length) throw badRequest("One or more excluded products are invalid");
  }
}

function deriveStatus(input: any, existing?: PromotionDocument | null) {
  let status = input.status;
  const now = new Date();
  if (status === "ACTIVE") {
    if (input.startsAt && input.startsAt > now) status = "SCHEDULED";
    if (input.endsAt && input.endsAt < now) status = "EXPIRED";
  }
  if (status === "SCHEDULED" && input.startsAt && input.startsAt <= now && (!input.endsAt || input.endsAt >= now)) {
    // keep scheduled unless explicitly activated; admin can activate
  }
  if (existing?.archivedAt) status = "ARCHIVED";
  return status;
}

export async function adminListPromotions(query: { status?: string; search?: string; page?: number; limit?: number }) {
  await expireStaleReservations();
  const filter: any = {};
  if (query.status) filter.status = query.status;
  if (query.search) {
    const q = String(query.search).trim();
    filter.$or = [{ name: { $regex: q, $options: "i" } }, { code: { $regex: q, $options: "i" } }];
  }
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const skip = (page - 1) * limit;
  const [docs, total] = await Promise.all([
    PromotionModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    PromotionModel.countDocuments(filter),
  ]);
  return { promotions: docs.map(mapPromotion), total, page, limit };
}

export async function adminGetPromotion(id: string) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Promotion not found");
  const doc = await PromotionModel.findById(id);
  if (!doc) throw notFound("Promotion not found");
  return { promotion: mapPromotion(doc) };
}

export async function adminCreatePromotion(input: any, actorId?: string | null) {
  const normalized = normalizePromotionInput(input);
  await assertRefs(normalized);
  if (normalized.code) {
    const existing = await PromotionModel.findOne({ code: normalized.code, archivedAt: null, status: { $nin: ["ARCHIVED"] } });
    if (existing) throw conflict("Promo code already exists");
  }
  normalized.status = deriveStatus(normalized);
  const doc = await PromotionModel.create({ ...normalized, createdBy: actorId || null, updatedBy: actorId || null });
  return { promotion: mapPromotion(doc) };
}

export async function adminUpdatePromotion(id: string, input: any, actorId?: string | null) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Promotion not found");
  const doc = await PromotionModel.findById(id);
  if (!doc) throw notFound("Promotion not found");
  const normalized = normalizePromotionInput({ ...mapPromotion(doc), ...input, code: input.code !== undefined ? input.code : doc.code });
  await assertRefs(normalized);
  if (normalized.code) {
    const existing = await PromotionModel.findOne({ code: normalized.code, _id: { $ne: doc._id }, archivedAt: null, status: { $nin: ["ARCHIVED"] } });
    if (existing) throw conflict("Promo code already exists");
  }
  normalized.status = deriveStatus(normalized, doc);
  Object.assign(doc, normalized, { updatedBy: actorId || null });
  await doc.save();
  return { promotion: mapPromotion(doc) };
}


export async function adminSetPromotionStatus(id: string, action: "activate" | "deactivate" | "archive", actorId?: string | null) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Promotion not found");
  const doc = await PromotionModel.findById(id);
  if (!doc) throw notFound("Promotion not found");
  const now = new Date();
  if (action === "archive") {
    doc.status = "ARCHIVED";
    doc.archivedAt = now;
  } else if (action === "deactivate") {
    if (doc.status !== "ARCHIVED") doc.status = "DISABLED";
  } else if (action === "activate") {
    if (doc.status === "ARCHIVED") throw badRequest("Archived promotions cannot be activated");
    if (doc.endsAt && doc.endsAt < now) {
      doc.status = "EXPIRED";
    } else if (doc.startsAt && doc.startsAt > now) {
      doc.status = "SCHEDULED";
    } else {
      doc.status = "ACTIVE";
    }
  }
  doc.updatedBy = actorId ? new mongoose.Types.ObjectId(actorId) : doc.updatedBy;
  await doc.save();
  return { promotion: mapPromotion(doc) };
}

export async function adminListPromotionRedemptions(promotionId: string, query: { page?: number; limit?: number }) {
  if (!mongoose.isValidObjectId(promotionId)) throw notFound("Promotion not found");
  const promo = await PromotionModel.findById(promotionId).lean();
  if (!promo) throw notFound("Promotion not found");
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const skip = (page - 1) * limit;
  const [docs, total] = await Promise.all([
    PromotionRedemptionModel.find({ promotionId }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    PromotionRedemptionModel.countDocuments({ promotionId }),
  ]);
  return { redemptions: docs.map(mapRedemption), total, page, limit };
}

export async function adminPromotionAnalytics(promotionId: string): Promise<{ analytics: PromotionAnalytics }> {
  if (!mongoose.isValidObjectId(promotionId)) throw notFound("Promotion not found");
  const promo = await PromotionModel.findById(promotionId).lean();
  if (!promo) throw notFound("Promotion not found");
  await expireStaleReservations();
  const now = new Date();
  const activeCutoff = new Date(now.getTime() - RESERVATION_MINUTES * 60_000);

  const [appliedAgg, pending, failedOrReleased, recent, byDate] = await Promise.all([
    PromotionRedemptionModel.aggregate([
      { $match: { promotionId: promo._id, status: "APPLIED" } },
      { $group: { _id: null, count: { $sum: 1 }, totalDiscount: { $sum: "$discountPesewas" } } },
    ]),
    PromotionRedemptionModel.countDocuments({ promotionId: promo._id, status: "RESERVED", reservedAt: { $gte: activeCutoff } }),
    PromotionRedemptionModel.countDocuments({ promotionId: promo._id, status: { $in: ["RELEASED", "FAILED"] } }),
    PromotionRedemptionModel.find({ promotionId: promo._id }).sort({ createdAt: -1 }).limit(20),
    PromotionRedemptionModel.aggregate([
      { $match: { promotionId: promo._id, status: "APPLIED" } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 }, discountPesewas: { $sum: "$discountPesewas" } } },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const applied = appliedAgg[0] || { count: 0, totalDiscount: 0 };
  const used = applied.count + pending;
  const remainingCapacity = promo.maxRedemptions === null || promo.maxRedemptions === undefined ? null : Math.max(0, promo.maxRedemptions - used);

  return {
    analytics: {
      promotionId: promo._id.toString(),
      totalSuccessfulRedemptions: applied.count,
      pendingReservations: pending,
      failedOrReleased,
      totalDiscountGrantedPesewas: applied.totalDiscount,
      remainingCapacity,
      recentRedemptions: recent.map(mapRedemption),
      redemptionsByDate: byDate.map((d: any) => ({ date: d._id, count: d.count, discountPesewas: d.discountPesewas })),
    },
  };
}

export async function listActivePublicPromotions() {
  const now = new Date();
  await expireStaleReservations(now);
  const docs = await PromotionModel.find({
    archivedAt: null,
    status: "ACTIVE",
    $and: [
      { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
      { $or: [{ endsAt: null }, { endsAt: { $gte: now } }] },
    ],
  }).sort({ createdAt: -1 }).limit(20);

  // Expose only safe public fields
  return {
    promotions: docs.map((d) => ({
      id: d._id.toString(),
      name: d.name,
      code: d.isAutomatic ? null : d.code, // hide private code? prompt says "private promo codes customers must enter" - better hide codes in general discovery unless automatic campaign; show name/description/banner.
      description: d.description ?? null,
      bannerImage: d.bannerImage ?? null,
      discountType: d.discountType,
      discountValue: d.discountValue,
      maxDiscountPesewas: d.maxDiscountPesewas ?? null,
      minSubtotalPesewas: d.minSubtotalPesewas ?? 0,
      scope: d.scope,
      fulfilmentType: d.fulfilmentType,
      isAutomatic: !!d.isAutomatic,
      endsAt: d.endsAt ? d.endsAt.toISOString() : null,
    })),
  };
}

export async function findBestAutomaticPromotion(ctx: Omit<PromotionValidationContext, 'code' | 'promotionId'>) {
  const now = ctx.now ?? new Date();
  await expireStaleReservations(now);
  const promos = await PromotionModel.find({
    archivedAt: null,
    isAutomatic: true,
    status: 'ACTIVE',
    $and: [
      { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
      { $or: [{ endsAt: null }, { endsAt: { $gte: now } }] },
    ],
  }).sort({ createdAt: -1 }).limit(20);
  let best: any = null;
  for (const promo of promos) {
    const result = await validatePromotionForPricing({ ...ctx, promotionId: promo._id.toString(), now }, undefined);
    if (result.valid && result.promoDoc) {
      const total = result.discountPesewas;
      if (!best || total > best.discountPesewas) best = result;
    }
  }
  return best;
}
