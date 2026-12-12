import crypto from "node:crypto";
import {
  FULFILMENT_TYPES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  ROLES,
  type CheckoutInitResponse,
  type CreateCheckoutInput,
  type Order,
  type OrderStatus,
  type PaymentStatus,
  type PublicOrderTracking,
} from "@bijou/shared";
import { badRequest, conflict, forbidden, notFound } from "../../utils/errors.js";
import { getEnv } from "../../config/env.js";
import { ProductModel } from "../products/product.model.js";
import { CategoryModel } from "../categories/category.model.js";
import { EventModel, type EventDocument } from "../events/event.model.js";
import { BusinessSettingsModel } from "../settings/business-settings.model.js";
import { getSettings } from "../settings/settings.service.js";
import { DeliveryModel } from "../deliveries/delivery.model.js";
import { RiderModel } from "../riders/rider.model.js";
import { UserModel } from "../users/user.model.js";
import { initializeTransaction, verifyTransaction } from "../payments/paystack.service.js";
import { OrderModel, type OrderDocument } from "./order.model.js";
import { emitOrderNotification, notifyStaffRoles } from "../notifications/notification.service.js";
import { ensureDeliveryForOrder, getDeliveryTrackingForOrder } from "../deliveries/delivery.service.js";
import { finalizePromotionForPaymentReference, findBestAutomaticPromotion, releasePromotionForPaymentReference, reservePromotionForCheckout, validatePromotionForPricing } from "../promotions/promotion.service.js";

function mapDeliveryMapLocation(mapLocation: any) {
  if (!mapLocation || typeof mapLocation.lat !== "number" || typeof mapLocation.lng !== "number") return null;
  const label = typeof mapLocation.label === "string" && mapLocation.label.trim() ? mapLocation.label.trim().slice(0, 300) : null;
  return {
    lat: mapLocation.lat,
    lng: mapLocation.lng,
    accuracy: typeof mapLocation.accuracy === "number" ? mapLocation.accuracy : null,
    source: mapLocation.source === "GPS" || mapLocation.source === "MAP" ? mapLocation.source : null,
    capturedAt: mapLocation.capturedAt ? new Date(mapLocation.capturedAt).toISOString() : null,
    label,
  };
}

function mapOrder(doc: OrderDocument, deliveryInfo?: any, options?: { includeDeliveryLocation?: boolean }): Order {
  const includeDeliveryLocation = options?.includeDeliveryLocation !== false;
  return {
    id: doc._id.toString(),
    reference: doc.reference,
    userId: doc.userId ? doc.userId.toString() : null,
    customer: {
      fullName: doc.customer.fullName,
      phone: doc.customer.phone,
      email: doc.customer.email ?? null,
    },
    fulfilmentType: doc.fulfilmentType,
    delivery: doc.delivery
      ? {
          address: doc.delivery.address,
          region: doc.delivery.region ?? null,
          city: doc.delivery.city ?? null,
          area: doc.delivery.area ?? null,
          landmark: doc.delivery.landmark ?? null,
          instructions: doc.delivery.instructions ?? null,
          mapLocation: includeDeliveryLocation ? mapDeliveryMapLocation(doc.delivery.mapLocation) : null,
        }
      : null,
    pickup: doc.pickup ? { location: doc.pickup.location, pickupTime: doc.pickup.pickupTime ?? null } : null,
    items: doc.items.map((item) => ({
      productId: item.productId.toString(),
      slug: item.slug,
      name: item.name,
      image: item.image ?? null,
      quantity: item.quantity,
      unitPricePesewas: item.unitPricePesewas,
      basePricePesewas: item.basePricePesewas,
      customizationTotalPesewas: item.customizationTotalPesewas,
      lineTotalPesewas: item.lineTotalPesewas,
      discountPesewas: item.discountPesewas,
      promotionDiscountPesewas: (item as any).promotionDiscountPesewas ?? 0,
      finalLineTotalPesewas: item.finalLineTotalPesewas,
      selections: item.selections.map((s) => ({
        groupId: s.groupId,
        groupName: s.groupName,
        optionId: s.optionId,
        optionLabel: s.optionLabel,
        priceDeltaPesewas: s.priceDeltaPesewas,
      })),
      specialInstructions: item.specialInstructions ?? null,
      appliedEventSlug: item.appliedEventSlug ?? null,
    })),
    subtotalPesewas: doc.subtotalPesewas,
    discountTotalPesewas: doc.discountTotalPesewas,
    deliveryFeePesewas: doc.deliveryFeePesewas,
    totalPesewas: doc.totalPesewas,
    currency: doc.currency,
    promotion: doc.promotion
      ? {
          promotionId: doc.promotion.promotionId.toString(),
          name: doc.promotion.name,
          code: doc.promotion.code ?? null,
          discountType: doc.promotion.discountType,
          discountValue: doc.promotion.discountValue,
          discountPesewas: doc.promotion.discountPesewas,
          deliveryDiscountPesewas: doc.promotion.deliveryDiscountPesewas,
        }
      : null,
    payment: {
      provider: doc.payment.provider,
      method: doc.payment.method ?? null,
      channel: doc.payment.channel ?? null,
      reference: doc.payment.reference,
      status: doc.payment.status,
      amountPesewas: doc.payment.amountPesewas,
      currency: doc.payment.currency,
      paidAt: doc.payment.paidAt ? doc.payment.paidAt.toISOString() : null,
      paystackTransactionId: doc.payment.paystackTransactionId ?? null,
      authorizationUrl: doc.payment.authorizationUrl ?? null,
      refunds: (doc.payment.refunds ?? []).map((r: any) => ({
        refundId: r.refundId ?? null,
        amountPesewas: r.amountPesewas,
        reason: r.reason ?? null,
        status: r.status,
        createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
        createdBy: r.createdBy ? r.createdBy.toString() : null,
      })),
      attempts: (doc.payment.attempts ?? []).map((a: any) => ({
        provider: a.provider,
        method: a.method ?? null,
        channel: a.channel ?? null,
        reference: a.reference,
        status: a.status,
        amountPesewas: a.amountPesewas,
        currency: a.currency,
        createdAt: a.createdAt ? new Date(a.createdAt).toISOString() : (a.initializedAt ? new Date(a.initializedAt).toISOString() : new Date().toISOString()),
        initializedAt: a.initializedAt ? new Date(a.initializedAt).toISOString() : null,
        verifiedAt: a.verifiedAt ? new Date(a.verifiedAt).toISOString() : null,
        paidAt: a.paidAt ? new Date(a.paidAt).toISOString() : null,
        paystackTransactionId: a.paystackTransactionId ?? null,
        authorizationUrl: a.authorizationUrl ?? null,
        failureReason: a.failureReason ?? null,
      })),
    },
    orderStatus: doc.orderStatus,
    statusHistory: doc.statusHistory.map((h) => ({
      status: h.status,
      note: h.note ?? null,
      actorRole: h.actorRole ?? null,
      actorId: h.actorId ? h.actorId.toString() : null,
      createdAt: h.createdAt.toISOString(),
    })),
    internalNotes: (doc as any).internalNotes ?? null,
    internalNotesUpdatedAt: (doc as any).internalNotesUpdatedAt ? new Date((doc as any).internalNotesUpdatedAt).toISOString() : null,
    internalNotesUpdatedBy: (doc as any).internalNotesUpdatedBy ? (doc as any).internalNotesUpdatedBy.toString() : null,
    internalNotesUpdatedByName: (doc as any).internalNotesUpdatedByName ?? null,
    deliveryInfo: deliveryInfo ? {
      status: deliveryInfo.status ?? null,
      riderId: deliveryInfo.riderId ? deliveryInfo.riderId.toString() : null,
      riderUserId: deliveryInfo.riderUserId ? deliveryInfo.riderUserId.toString() : null,
      riderName: deliveryInfo.riderName ?? null,
      riderPhone: deliveryInfo.riderPhone ?? null,
      assignedAt: deliveryInfo.assignedAt ? new Date(deliveryInfo.assignedAt).toISOString() : null,
      deliveredAt: deliveryInfo.deliveredAt ? new Date(deliveryInfo.deliveredAt).toISOString() : null,
      failureReason: deliveryInfo.failureReason ?? null,
    } : undefined,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toPublicTracking(doc: OrderDocument): PublicOrderTracking {
  return {
    reference: doc.reference,
    customerFirstName: doc.customer.fullName.trim().split(/\s+/)[0] || "Customer",
    fulfilmentType: doc.fulfilmentType,
    delivery: doc.delivery
      ? {
          address: doc.delivery.address,
          area: doc.delivery.area ?? null,
          city: doc.delivery.city ?? null,
          region: doc.delivery.region ?? null,
          landmark: doc.delivery.landmark ?? null,
        }
      : null,
    pickup: doc.pickup ? { location: doc.pickup.location, pickupTime: doc.pickup.pickupTime ?? null } : null,
    items: doc.items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      lineTotalPesewas: item.finalLineTotalPesewas,
      selections: item.selections.map((s) => ({ groupName: s.groupName, optionLabel: s.optionLabel })),
    })),
    subtotalPesewas: doc.subtotalPesewas,
    discountTotalPesewas: doc.discountTotalPesewas,
    deliveryFeePesewas: doc.deliveryFeePesewas,
    totalPesewas: doc.totalPesewas,
    currency: doc.currency,
    payment: {
      status: doc.payment.status,
      method: doc.payment.method ?? null,
      channel: doc.payment.channel ?? null,
      reference: doc.payment.reference,
      paidAt: doc.payment.paidAt ? doc.payment.paidAt.toISOString() : null,
    },
    orderStatus: doc.orderStatus,
    statusHistory: doc.statusHistory.map((h) => ({
      status: h.status,
      note: h.note ?? null,
      actorRole: h.actorRole ?? null,
      actorId: h.actorId ? h.actorId.toString() : null,
      createdAt: h.createdAt.toISOString(),
    })),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function makeReference() {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}`;
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `BIJ-${ymd}-${rand}`;
}

function makePaymentReference(orderReference: string) {
  return `PAY-${orderReference}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function getPaymentFailureReason(status: PaymentStatus, gatewayResponse?: string | null) {
  if (status === PAYMENT_STATUSES.ABANDONED) return "Payment was not completed.";
  if (status === PAYMENT_STATUSES.FAILED) return gatewayResponse?.trim() || "Payment failed.";
  return null;
}

function syncCurrentPaymentFromAttempt(order: OrderDocument, attempt: any) {
  order.payment.provider = "PAYSTACK";
  order.payment.reference = attempt.reference;
  order.payment.status = attempt.status;
  order.payment.amountPesewas = attempt.amountPesewas;
  order.payment.currency = attempt.currency || "GHS";
  order.payment.method = attempt.method ?? null;
  order.payment.channel = attempt.channel ?? null;
  order.payment.paidAt = attempt.paidAt ?? null;
  order.payment.paystackTransactionId = attempt.paystackTransactionId ?? null;
  order.payment.authorizationUrl = attempt.authorizationUrl ?? null;
  order.payment.accessCode = attempt.accessCode ?? null;
  order.payment.lastVerifiedAt = attempt.verifiedAt ?? order.payment.lastVerifiedAt ?? null;
}

function findAttemptByReference(order: OrderDocument, reference: string) {
  const attempts = (order.payment.attempts ?? []) as any[];
  return attempts.find((a) => a.reference === reference) ?? null;
}

async function findOrderByAnyPaymentReference(reference: string) {
  return OrderModel.findOne({
    $or: [{ "payment.reference": reference }, { "payment.attempts.reference": reference }],
  });
}

function isEventActiveToday(event: any, now = new Date()): boolean {
  if (!event.enabled) return false;
  if (event.recurringDay !== null && event.recurringDay !== now.getDay()) return false;
  if (event.startTime || event.endTime) {
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const current = `${hh}:${mm}`;
    if (event.startTime && current < event.startTime) return false;
    if (event.endTime && current > event.endTime) return false;
  }
  return true;
}

function computeDiscount(unitPricePesewas: number, promotion: any) {
  if (!promotion?.enabled || promotion.discountValue <= 0) return 0;
  if (promotion.discountType === "PERCENT") {
    const pct = Math.min(100, promotion.discountValue);
    return Math.round((unitPricePesewas * pct) / 100);
  }
  return Math.min(unitPricePesewas, promotion.discountValue);
}

function promotionApplies(promotion: any, productId: string, categorySlug: string | null) {
  if (!promotion?.enabled) return false;
  if (promotion.appliesTo === "ALL") return true;
  if (promotion.appliesTo === "PRODUCT") return (promotion.productIds ?? []).includes(productId);
  if (promotion.appliesTo === "CATEGORY") return !!categorySlug && (promotion.categorySlugs ?? []).includes(categorySlug);
  return false;
}

type ValidatedItem = {
  productId: string;
  slug: string;
  name: string;
  image: string | null;
  quantity: number;
  basePricePesewas: number;
  customizationTotalPesewas: number;
  unitPricePesewas: number;
  discountPesewas: number;
  finalUnitPricePesewas: number;
  lineTotalPesewas: number;
  finalLineTotalPesewas: number;
  selections: Array<{ groupId: string; groupName: string; optionId: string; optionLabel: string; priceDeltaPesewas: number }>;
  specialInstructions: string | null;
  appliedEventSlug: string | null;
  categorySlug: string | null;
};

async function validateAndPriceItems(inputItems: CreateCheckoutInput["items"], now = new Date()) {
  const productIds = [...new Set(inputItems.map((i: { productId: string }) => i.productId))];
  const products = await ProductModel.find({ _id: { $in: productIds } }).lean();
  const productMap = new Map(products.map((p: any) => [p._id.toString(), p]));

  const categoryIds = [...new Set(products.map((p: any) => p.categoryId?.toString()).filter(Boolean))];
  const categories = categoryIds.length ? await CategoryModel.find({ _id: { $in: categoryIds } }).lean() : [];
  const categorySlugById = new Map(categories.map((c: any) => [c._id.toString(), c.slug as string]));

  const eventDocs = await EventModel.find({ enabled: true }).lean<EventDocument[]>();
  const activeEvents = eventDocs
    .map((d: any) => ({
      ...d,
      id: d._id.toString(),
      promotion: d.promotion ?? null,
      recurringDay: d.recurringDay ?? null,
      startTime: d.startTime ?? null,
      endTime: d.endTime ?? null,
    }))
    .filter((e: any) => isEventActiveToday(e, now) && e.promotion?.enabled);

  const validated: ValidatedItem[] = [];
  let subtotalPesewas = 0;
  let discountTotalPesewas = 0;

  for (const item of inputItems) {
    const product: any = productMap.get(item.productId);
    if (!product) throw badRequest(`Product not found: ${item.productId}`);
    if (product.availability !== "AVAILABLE") throw badRequest(`${product.name} is currently unavailable`);

    const selectedIds = item.selectedOptionIds ?? [];
    const selectedSet = new Set(selectedIds);
    const selections: ValidatedItem["selections"] = [];
    let customizationTotalPesewas = 0;

    for (const group of product.customizationGroups ?? []) {
      const groupOptions = group.options ?? [];
      const selectedInGroup = groupOptions.filter((o: any) => selectedSet.has(o.id));
      if (group.required && selectedInGroup.length === 0) {
        throw badRequest(`${product.name}: ${group.name} is required`);
      }
      if (group.type === "single" && selectedInGroup.length > 1) {
        throw badRequest(`${product.name}: ${group.name} allows only one selection`);
      }
      if (group.minSelections && selectedInGroup.length < group.minSelections) {
        throw badRequest(`${product.name}: ${group.name} requires at least ${group.minSelections} selection(s)`);
      }
      if (group.maxSelections !== null && group.maxSelections !== undefined && selectedInGroup.length > group.maxSelections) {
        throw badRequest(`${product.name}: ${group.name} allows at most ${group.maxSelections} selection(s)`);
      }
      for (const opt of selectedInGroup) {
        if (!opt.isAvailable) throw badRequest(`${product.name}: ${opt.label} is unavailable`);
        customizationTotalPesewas += opt.priceDeltaPesewas || 0;
        selections.push({
          groupId: group.id,
          groupName: group.name,
          optionId: opt.id,
          optionLabel: opt.label,
          priceDeltaPesewas: opt.priceDeltaPesewas || 0,
        });
      }
    }

    // Reject unknown option IDs
    const knownIds = new Set<string>();
    for (const group of product.customizationGroups ?? []) for (const opt of group.options ?? []) knownIds.add(opt.id);
    for (const id of selectedIds) {
      if (!knownIds.has(id)) throw badRequest(`${product.name}: invalid customization option`);
    }

    const basePricePesewas = Number(product.pricePesewas);
    const unitPricePesewas = basePricePesewas + customizationTotalPesewas;
    const categorySlug = categorySlugById.get(product.categoryId?.toString()) ?? null;

    let bestDiscount = 0;
    let appliedEventSlug: string | null = null;
    for (const event of activeEvents) {
      const promo = event.promotion!;
      if (!promotionApplies(promo, item.productId, categorySlug)) continue;
      const discount = computeDiscount(unitPricePesewas, promo);
      if (discount > bestDiscount) {
        bestDiscount = discount;
        appliedEventSlug = event.slug;
      }
    }

    const finalUnitPricePesewas = Math.max(0, unitPricePesewas - bestDiscount);
    const lineTotalPesewas = unitPricePesewas * item.quantity;
    const finalLineTotalPesewas = finalUnitPricePesewas * item.quantity;
    subtotalPesewas += lineTotalPesewas;
    discountTotalPesewas += bestDiscount * item.quantity;

    validated.push({
      productId: item.productId,
      slug: String(product.slug),
      name: String(product.name),
      image: Array.isArray(product.images) && product.images[0] ? String(product.images[0]) : null,
      quantity: item.quantity,
      basePricePesewas,
      customizationTotalPesewas,
      unitPricePesewas,
      discountPesewas: bestDiscount,
      finalUnitPricePesewas,
      lineTotalPesewas,
      finalLineTotalPesewas,
      selections,
      specialInstructions: item.specialInstructions?.trim() ? item.specialInstructions.trim() : null,
      appliedEventSlug,
      categorySlug,
    });
  }

  return {
    items: validated,
    subtotalPesewas,
    discountTotalPesewas,
    totalBeforeDeliveryPesewas: Math.max(0, subtotalPesewas - discountTotalPesewas),
  };
}

async function getDeliveryFeePesewas(fulfilmentType: string) {
  if (fulfilmentType !== FULFILMENT_TYPES.DELIVERY) return 0;
  const settings = await BusinessSettingsModel.findOne({ key: "default" }).lean();
  if (!settings?.delivery?.enabled) return 0;
  return Math.max(0, Number(settings.delivery.baseFeePesewas || 0));
}

async function getPickupLocation() {
  const settings = await BusinessSettingsModel.findOne({ key: "default" }).lean();
  return settings?.contact?.address || settings?.cafeInfo?.name || "Bijou Caffe";
}

function allocatePromotionDiscount(pricedItems: Array<any>, promo: any, discountPesewas: number) {
  if (discountPesewas <= 0 || promo.discountType === "FREE_DELIVERY") return pricedItems.map(() => 0);
  const excluded = new Set((promo.excludedProductIds ?? []).map((v: any) => v.toString?.() ?? String(v)));
  const eligibleProducts = new Set((promo.eligibleProductIds ?? []).map((v: any) => v.toString?.() ?? String(v)));
  const eligibleCategories = new Set((promo.eligibleCategorySlugs ?? []).map((s: string) => String(s).toLowerCase()));
  const eligibleFlags = pricedItems.map((item) => {
    if (excluded.has(item.productId)) return false;
    if (promo.scope === "PRODUCT") return eligibleProducts.has(item.productId);
    if (promo.scope === "CATEGORY") return !!item.categorySlug && eligibleCategories.has(String(item.categorySlug).toLowerCase());
    return true;
  });
  const eligibleTotals = pricedItems.map((item, i) => (eligibleFlags[i] ? Math.max(0, item.finalLineTotalPesewas) : 0));
  const eligibleSubtotal = eligibleTotals.reduce((a, b) => a + b, 0);
  if (eligibleSubtotal <= 0) return pricedItems.map(() => 0);
  const raw = eligibleTotals.map((t) => Math.floor((discountPesewas * t) / eligibleSubtotal));
  let remainder = discountPesewas - raw.reduce((a, b) => a + b, 0);
  for (let i = 0; i < raw.length && remainder > 0; i++) {
    if (eligibleTotals[i] > 0 && raw[i] < eligibleTotals[i]) { raw[i] += 1; remainder -= 1; }
  }
  for (let i = 0; i < raw.length; i++) raw[i] = Math.min(raw[i], eligibleTotals[i]);
  return raw;
}

export async function createCheckout(input: CreateCheckoutInput, userId: string): Promise<CheckoutInitResponse> {
  if (!userId) throw forbidden("Authentication required");
  const env = getEnv();
  const now = new Date();

  // Enforce store availability server-side. The storefront hides controls, but
  // the API must never accept orders while the cafe is closed or a fulfilment
  // method is switched off in business settings.
  const businessSettings = await BusinessSettingsModel.findOne({ key: "default" }).lean();
  const operations: any = (businessSettings as any)?.operations ?? null;
  if (operations?.temporaryClosure) {
    throw conflict(String(operations.closureMessage || "").trim() || "We are temporarily closed and not accepting orders right now.");
  }
  if (operations?.acceptingOrders === false) {
    throw conflict("We are not accepting orders right now. Please try again later.");
  }
  if (input.fulfilmentType === FULFILMENT_TYPES.DELIVERY && operations?.deliveryEnabled === false) {
    throw badRequest("Delivery is currently unavailable. Please choose pickup or try again later.");
  }
  if (input.fulfilmentType === FULFILMENT_TYPES.PICKUP && operations?.pickupEnabled === false) {
    throw badRequest("Pickup is currently unavailable. Please choose delivery or try again later.");
  }

  const priced = await validateAndPriceItems(input.items, now);
  const baseDeliveryFeePesewas = await getDeliveryFeePesewas(input.fulfilmentType);
  let deliveryFeePesewas = baseDeliveryFeePesewas;
  let promotionSnapshot: any = null;
  let promotionDiscountPesewas = 0;
  let promotionDeliveryDiscountPesewas = 0;
  let promotionItemDiscounts: number[] = priced.items.map(() => 0);

  const promoCode = String((input as any).promoCode || "").trim();
  const pricedForPromo = priced.items.map((item) => ({
    productId: item.productId,
    categorySlug: (item as any).categorySlug ?? null,
    quantity: item.quantity,
    unitPricePesewas: item.unitPricePesewas,
    finalLineTotalPesewas: item.finalLineTotalPesewas,
    lineTotalPesewas: item.lineTotalPesewas,
  }));
  let appliedPromotionId: string | null = null;
  const promoResult = promoCode
    ? await validatePromotionForPricing({
        code: promoCode,
        fulfilmentType: input.fulfilmentType as "DELIVERY" | "PICKUP",
        items: pricedForPromo,
        subtotalPesewas: priced.subtotalPesewas,
        deliveryFeePesewas: baseDeliveryFeePesewas,
        userId: userId ?? null,
        now,
      })
    : await findBestAutomaticPromotion({
        fulfilmentType: input.fulfilmentType as "DELIVERY" | "PICKUP",
        items: pricedForPromo,
        subtotalPesewas: priced.subtotalPesewas,
        deliveryFeePesewas: baseDeliveryFeePesewas,
        userId: userId ?? null,
        now,
      });

  if (promoCode && (!promoResult || !promoResult.valid || !promoResult.promoDoc)) {
    throw badRequest(promoResult?.message || "Promo code is invalid");
  }
  if (promoResult && promoResult.valid && promoResult.promoDoc) {
    const promoDoc = promoResult.promoDoc;
    appliedPromotionId = promoDoc._id.toString();
    promotionDiscountPesewas = promoResult.discountPesewas;
    promotionDeliveryDiscountPesewas = promoResult.deliveryDiscountPesewas;
    promotionItemDiscounts = allocatePromotionDiscount(pricedForPromo, promoDoc, promoResult.discountPesewas - promoResult.deliveryDiscountPesewas);
    if (promoDoc.discountType === "FREE_DELIVERY") {
      deliveryFeePesewas = Math.max(0, baseDeliveryFeePesewas - promotionDeliveryDiscountPesewas);
    }
    promotionSnapshot = {
      promotionId: promoDoc._id,
      name: promoDoc.name,
      code: promoDoc.code ?? null,
      discountType: promoDoc.discountType,
      discountValue: promoDoc.discountValue,
      discountPesewas: promotionDiscountPesewas,
      deliveryDiscountPesewas: promotionDeliveryDiscountPesewas,
    };
  }

  const itemsWithPromotion = priced.items.map((item, idx) => {
    const promoDisc = Math.max(0, promotionItemDiscounts[idx] || 0);
    const finalLineTotalPesewas = Math.max(0, item.finalLineTotalPesewas - promoDisc);
    return { ...item, promotionDiscountPesewas: promoDisc, finalLineTotalPesewas };
  });
  const promotionItemsTotal = promotionItemDiscounts.reduce((a, b) => a + b, 0);
  const discountTotalPesewas = priced.discountTotalPesewas + promotionItemsTotal + promotionDeliveryDiscountPesewas;
  const totalBeforeDeliveryPesewas = Math.max(0, priced.subtotalPesewas - priced.discountTotalPesewas - promotionItemsTotal);
  const totalPesewas = totalBeforeDeliveryPesewas + deliveryFeePesewas;

  if (totalPesewas <= 0) throw badRequest("Order total must be greater than zero");

  const orderReference = makeReference();
  const paymentReference = makePaymentReference(orderReference);
  const pickupLocation = await getPickupLocation();

  const delivery =
    input.fulfilmentType === FULFILMENT_TYPES.DELIVERY
      ? {
          address: input.delivery?.address?.trim() || "",
          region: input.delivery?.region?.trim() || null,
          city: input.delivery?.city?.trim() || null,
          area: input.delivery?.area?.trim() || null,
          landmark: input.delivery?.landmark?.trim() || null,
          instructions: input.delivery?.instructions?.trim() || null,
          mapLocation: input.delivery?.mapLocation
            ? {
                lat: input.delivery.mapLocation.lat,
                lng: input.delivery.mapLocation.lng,
                accuracy: typeof input.delivery.mapLocation.accuracy === "number" ? input.delivery.mapLocation.accuracy : null,
                source: input.delivery.mapLocation.source === "MAP" ? "MAP" : "GPS",
                capturedAt: input.delivery.mapLocation.capturedAt ? new Date(input.delivery.mapLocation.capturedAt) : new Date(),
                label: typeof (input.delivery.mapLocation as any).label === "string" && (input.delivery.mapLocation as any).label.trim() ? String((input.delivery.mapLocation as any).label).trim().slice(0, 300) : null,
              }
            : null,
        }
      : null;
  if (input.fulfilmentType === FULFILMENT_TYPES.DELIVERY && !delivery?.address) {
    throw badRequest("Delivery address is required");
  }

  const pickup =
    input.fulfilmentType === FULFILMENT_TYPES.PICKUP
      ? {
          location: pickupLocation,
          pickupTime: input.pickup?.pickupTime?.trim() || null,
        }
      : null;

  const initialStatus = ORDER_STATUSES.PENDING_PAYMENT;
  const statusHistory = [
    {
      status: initialStatus,
      note: "Order created and awaiting payment",
      actorRole: userId ? ROLES.CUSTOMER : "GUEST",
      actorId: userId || null,
      createdAt: now,
    },
  ];

  const email = input.customer.email?.trim() || (userId ? null : null);
  const paystackEmail = email || `orders+${paymentReference.toLowerCase()}@bijoucaffe.com`;
  const callbackUrl = `${env.APP_BASE_URL.replace(/\/$/, "")}/checkout/verify?reference=${encodeURIComponent(paymentReference)}`;

  const initialAttempt = {
    provider: "PAYSTACK" as const,
    method: null,
    channel: null,
    reference: paymentReference,
    status: PAYMENT_STATUSES.PENDING,
    amountPesewas: totalPesewas,
    currency: "GHS" as const,
    initializedAt: now,
    verifiedAt: null,
    paidAt: null,
    paystackTransactionId: null,
    authorizationUrl: null,
    accessCode: null,
    failureReason: null,
  };

  const doc = await OrderModel.create({
    reference: orderReference,
    userId: userId || null,
    customer: {
      fullName: input.customer.fullName.trim(),
      phone: input.customer.phone.trim(),
      email: email || null,
    },
    fulfilmentType: input.fulfilmentType,
    delivery,
    pickup,
    items: itemsWithPromotion.map((item) => ({
      productId: item.productId,
      slug: item.slug,
      name: item.name,
      image: item.image,
      quantity: item.quantity,
      unitPricePesewas: item.unitPricePesewas,
      basePricePesewas: item.basePricePesewas,
      customizationTotalPesewas: item.customizationTotalPesewas,
      lineTotalPesewas: item.lineTotalPesewas,
      discountPesewas: item.discountPesewas,
      promotionDiscountPesewas: item.promotionDiscountPesewas ?? 0,
      finalLineTotalPesewas: item.finalLineTotalPesewas,
      selections: item.selections,
      specialInstructions: item.specialInstructions,
      appliedEventSlug: item.appliedEventSlug,
    })),
    subtotalPesewas: priced.subtotalPesewas,
    discountTotalPesewas,
    deliveryFeePesewas,
    totalPesewas,
    currency: "GHS",
    promotion: promotionSnapshot,
    payment: {
      provider: "PAYSTACK",
      method: null,
      channel: null,
      reference: paymentReference,
      status: PAYMENT_STATUSES.PENDING,
      amountPesewas: totalPesewas,
      currency: "GHS",
      paidAt: null,
      paystackTransactionId: null,
      authorizationUrl: null,
      accessCode: null,
      lastVerifiedAt: null,
      refunds: [],
      attempts: [initialAttempt],
    },
    orderStatus: initialStatus,
    statusHistory,
  });

  let promotionReserved = false;
  try {
    if (promotionSnapshot) {
      await reservePromotionForCheckout({
        code: promoCode || undefined,
        promotionId: appliedPromotionId || undefined,
        userId: userId ?? null,
        paymentReference,
        orderId: doc._id.toString(),
        orderReference,
        fulfilmentType: input.fulfilmentType as "DELIVERY" | "PICKUP",
        items: pricedForPromo,
        subtotalPesewas: priced.subtotalPesewas,
        deliveryFeePesewas: baseDeliveryFeePesewas,
        now,
      });
      promotionReserved = true;
    }

    const init = await initializeTransaction({
      email: paystackEmail,
      amount: totalPesewas,
      reference: paymentReference,
      callbackUrl,
      channels: input.paymentChannels,
      metadata: {
        orderReference,
        userId: userId ?? null,
        fulfilmentType: input.fulfilmentType,
        customerName: input.customer.fullName,
        customerPhone: input.customer.phone,
        promoCode: promoCode || null,
        custom_fields: [
          { display_name: "Order Reference", variable_name: "order_reference", value: orderReference },
          { display_name: "Fulfilment", variable_name: "fulfilment_type", value: input.fulfilmentType },
        ],
      },
    });

    const attempt = findAttemptByReference(doc, paymentReference);
    if (attempt) {
      attempt.reference = init.reference;
      attempt.authorizationUrl = init.authorizationUrl;
      attempt.accessCode = init.accessCode;
      attempt.status = PAYMENT_STATUSES.PENDING;
      attempt.initializedAt = now;
      attempt.failureReason = null;
    }
    doc.payment.reference = init.reference;
    doc.payment.authorizationUrl = init.authorizationUrl;
    doc.payment.accessCode = init.accessCode;
    doc.payment.status = PAYMENT_STATUSES.PENDING;
    await doc.save();

    await emitOrderNotification("ORDER_RECEIVED", {
      orderReference: doc.reference,
      userId: doc.userId?.toString() ?? null,
      phone: doc.customer.phone,
      email: doc.customer.email,
    });

    return {
      order: mapOrder(doc),
      authorizationUrl: init.authorizationUrl,
      accessCode: init.accessCode,
    };
  } catch (err) {
    if (promotionReserved) {
      try { await releasePromotionForPaymentReference(paymentReference, "CHECKOUT_FAILED"); } catch { /* best effort */ }
    }
    const attempt = findAttemptByReference(doc, paymentReference);
    if (attempt) {
      attempt.status = PAYMENT_STATUSES.FAILED;
      attempt.failureReason = err instanceof Error ? err.message : "Payment initialization failed";
      attempt.verifiedAt = new Date();
    }
    doc.payment.status = PAYMENT_STATUSES.FAILED;
    syncCurrentPaymentFromAttempt(doc, attempt || { reference: paymentReference, status: PAYMENT_STATUSES.FAILED, amountPesewas: totalPesewas, currency: "GHS", method: null, channel: null, paidAt: null, paystackTransactionId: null, authorizationUrl: null, accessCode: null, verifiedAt: new Date() });
    doc.statusHistory.push({
      status: doc.orderStatus,
      note: "Payment initialization failed",
      actorRole: "SYSTEM",
      actorId: null as any,
      createdAt: new Date(),
    });
    await doc.save();
    throw err;
  }
}

function paymentStatusFromPaystack(status: string): PaymentStatus {
  const s = status.toLowerCase();
  if (s === "success") return PAYMENT_STATUSES.SUCCESS;
  if (s === "failed") return PAYMENT_STATUSES.FAILED;
  if (s === "abandoned") return PAYMENT_STATUSES.ABANDONED;
  return PAYMENT_STATUSES.PENDING;
}

function orderStatusForPayment(paymentStatus: PaymentStatus, current: OrderStatus): OrderStatus {
  if (paymentStatus === PAYMENT_STATUSES.SUCCESS) {
    if (current === ORDER_STATUSES.PENDING_PAYMENT) return ORDER_STATUSES.AWAITING_CONFIRMATION;
    return current;
  }
  if (paymentStatus === PAYMENT_STATUSES.FAILED || paymentStatus === PAYMENT_STATUSES.ABANDONED) {
    if (current === ORDER_STATUSES.PENDING_PAYMENT) return ORDER_STATUSES.PENDING_PAYMENT;
    return current;
  }
  return current;
}

export async function applyPaymentVerification(reference: string) {
  const order = await findOrderByAnyPaymentReference(reference);
  if (!order) throw notFound("Order not found for payment reference");

  const verification = await verifyTransaction(reference);
  if (verification.currency !== "GHS") throw badRequest("Unexpected payment currency");
  if (verification.amount !== order.totalPesewas) {
    throw badRequest("Payment amount does not match order total");
  }

  const nextPaymentStatus = paymentStatusFromPaystack(verification.status);
  const verifiedAt = new Date();
  const attempt = findAttemptByReference(order, reference);
  const isCurrentReference = order.payment.reference === reference;
  const orderAlreadyPaid = order.payment.status === PAYMENT_STATUSES.SUCCESS;

  // Never downgrade a successful order because an older/other attempt failed/abandoned/pending.
  if (orderAlreadyPaid && nextPaymentStatus !== PAYMENT_STATUSES.SUCCESS) {
    if (attempt) {
      attempt.verifiedAt = verifiedAt;
      if (!attempt.paystackTransactionId && verification.transactionId) attempt.paystackTransactionId = verification.transactionId;
      if (!attempt.channel) attempt.channel = verification.channel ?? verification.authorization?.channel ?? null;
      if (!attempt.method) attempt.method = verification.channel ?? null;
      if (attempt.status === PAYMENT_STATUSES.PENDING) {
        attempt.status = nextPaymentStatus;
        attempt.failureReason = getPaymentFailureReason(nextPaymentStatus, verification.gatewayResponse);
      }
    }
    order.payment.lastVerifiedAt = verifiedAt;
    await order.save();
    return { order: mapOrder(order), verified: true };
  }

  // Idempotent success replay.
  if (orderAlreadyPaid && nextPaymentStatus === PAYMENT_STATUSES.SUCCESS) {
    if (attempt) {
      attempt.status = PAYMENT_STATUSES.SUCCESS;
      attempt.verifiedAt = verifiedAt;
      attempt.paidAt = attempt.paidAt ?? (verification.paidAt ? new Date(verification.paidAt) : order.payment.paidAt ?? verifiedAt);
      attempt.channel = verification.channel ?? verification.authorization?.channel ?? attempt.channel ?? null;
      attempt.method = verification.channel ?? attempt.method ?? null;
      attempt.paystackTransactionId = verification.transactionId ?? attempt.paystackTransactionId ?? null;
      attempt.failureReason = null;
    }
    order.payment.lastVerifiedAt = verifiedAt;
    if (!order.payment.paystackTransactionId && verification.transactionId) order.payment.paystackTransactionId = verification.transactionId;
    syncCurrentPaymentFromAttempt(order, attempt || { ...order.payment, reference, status: PAYMENT_STATUSES.SUCCESS, verifiedAt, paidAt: order.payment.paidAt ?? verifiedAt });
    await order.save();
    try { await finalizePromotionForPaymentReference(reference); } catch { /* best effort */ }
    return { order: mapOrder(order), verified: true };
  }

  // Update the matching attempt.
  if (attempt) {
    // Don't downgrade a successful attempt record.
    if (attempt.status !== PAYMENT_STATUSES.SUCCESS) {
      attempt.status = nextPaymentStatus;
      attempt.failureReason = getPaymentFailureReason(nextPaymentStatus, verification.gatewayResponse);
    }
    attempt.verifiedAt = verifiedAt;
    attempt.channel = verification.channel ?? verification.authorization?.channel ?? attempt.channel ?? null;
    attempt.method = verification.channel ?? attempt.method ?? null;
    attempt.paystackTransactionId = verification.transactionId ?? attempt.paystackTransactionId ?? null;
    if (nextPaymentStatus === PAYMENT_STATUSES.SUCCESS) {
      attempt.paidAt = verification.paidAt ? new Date(verification.paidAt) : (attempt.paidAt ?? verifiedAt);
      attempt.failureReason = null;
    }
  }

  // If this is an old attempt (not current) and it's not a success, record it but don't disturb current pending retry.
  if (!isCurrentReference && nextPaymentStatus !== PAYMENT_STATUSES.SUCCESS) {
    order.payment.lastVerifiedAt = verifiedAt;
    // If current attempt has no explicit status history for this old ref, keep quiet except attempt record.
    await order.save();
    if (nextPaymentStatus === PAYMENT_STATUSES.FAILED) {
      try { await releasePromotionForPaymentReference(reference, "PAYMENT_FAILED"); } catch { /* best effort */ }
    } else if (nextPaymentStatus === PAYMENT_STATUSES.ABANDONED) {
      try { await releasePromotionForPaymentReference(reference, "PAYMENT_ABANDONED"); } catch { /* best effort */ }
    }
    return { order: mapOrder(order), verified: false };
  }

  // Apply to current order payment state (current attempt, or a successful older attempt).
  const effectiveAttempt = attempt || {
    provider: "PAYSTACK",
    reference,
    status: nextPaymentStatus,
    amountPesewas: order.totalPesewas,
    currency: "GHS",
    method: verification.channel ?? null,
    channel: verification.channel ?? verification.authorization?.channel ?? null,
    paystackTransactionId: verification.transactionId ?? null,
    authorizationUrl: order.payment.authorizationUrl ?? null,
    accessCode: order.payment.accessCode ?? null,
    verifiedAt,
    paidAt: nextPaymentStatus === PAYMENT_STATUSES.SUCCESS ? (verification.paidAt ? new Date(verification.paidAt) : verifiedAt) : null,
    initializedAt: null,
    failureReason: getPaymentFailureReason(nextPaymentStatus, verification.gatewayResponse),
  };

  let autoConfirmedAndDispatched = false;
  let manualConfirmationRequired = false;

  if (nextPaymentStatus === PAYMENT_STATUSES.SUCCESS) {
    syncCurrentPaymentFromAttempt(order, effectiveAttempt);
    order.payment.status = PAYMENT_STATUSES.SUCCESS;
    order.payment.paidAt = verification.paidAt ? new Date(verification.paidAt) : (order.payment.paidAt ?? verifiedAt);
    order.payment.lastVerifiedAt = verifiedAt;
    if (order.orderStatus === ORDER_STATUSES.PENDING_PAYMENT) {
      const { settings } = await getSettings();
      const mode = (settings as any)?.orderConfirmation?.mode === "AUTOMATIC" ? "AUTOMATIC" : "MANUAL";
      order.statusHistory.push({
        status: ORDER_STATUSES.AWAITING_CONFIRMATION,
        note: "Payment verified via Paystack",
        actorRole: "SYSTEM",
        actorId: null as any,
        createdAt: verifiedAt,
      });
      if (mode === "AUTOMATIC") {
        order.orderStatus = ORDER_STATUSES.CONFIRMED;
        order.statusHistory.push({
          status: ORDER_STATUSES.CONFIRMED,
          note: "Order automatically confirmed after successful Paystack verification",
          actorRole: "SYSTEM",
          actorId: null as any,
          createdAt: verifiedAt,
        });
        order.statusHistory.push({
          status: ORDER_STATUSES.CONFIRMED,
          note: "Dispatched to kitchen (automatic confirmation)",
          actorRole: "SYSTEM",
          actorId: null as any,
          createdAt: verifiedAt,
        });
        autoConfirmedAndDispatched = true;
      } else {
        order.orderStatus = ORDER_STATUSES.AWAITING_CONFIRMATION;
        manualConfirmationRequired = true;
      }
    } else if (order.orderStatus === ORDER_STATUSES.CANCELLED) {
      order.statusHistory.push({
        status: ORDER_STATUSES.CANCELLED,
        note: "Payment confirmed by Paystack after order cancellation; payment recorded for admin review/refund",
        actorRole: "SYSTEM",
        actorId: null as any,
        createdAt: verifiedAt,
      });
    }
  } else {
    // Only update current payment status when this is the current attempt.
    if (isCurrentReference) {
      syncCurrentPaymentFromAttempt(order, effectiveAttempt);
      order.payment.status = nextPaymentStatus;
      order.payment.lastVerifiedAt = verifiedAt;
      if (nextPaymentStatus === PAYMENT_STATUSES.FAILED) {
        order.statusHistory.push({ status: order.orderStatus, note: "Payment failed", actorRole: "SYSTEM", actorId: null as any, createdAt: verifiedAt });
      } else if (nextPaymentStatus === PAYMENT_STATUSES.ABANDONED) {
        order.statusHistory.push({ status: order.orderStatus, note: "Payment abandoned", actorRole: "SYSTEM", actorId: null as any, createdAt: verifiedAt });
      }
    } else {
      order.payment.lastVerifiedAt = verifiedAt;
    }
  }

  await order.save();
  if (nextPaymentStatus === PAYMENT_STATUSES.SUCCESS) {
    try { await finalizePromotionForPaymentReference(reference); } catch { /* best effort */ }
    if (autoConfirmedAndDispatched) {
      // Auto mode: order is confirmed and dispatched to kitchen now.
      await emitOrderNotification("ORDER_CONFIRMED", { orderReference: order.reference, userId: order.userId?.toString() ?? null, phone: order.customer.phone, email: order.customer.email, reason: "AUTO_CONFIRMED_PAYSTACK" });
    } else if (manualConfirmationRequired) {
      // Manual mode: paid but awaiting admin confirmation; do not dispatch to kitchen.
      await emitOrderNotification("PAYMENT_SUCCESSFUL", { orderReference: order.reference, userId: order.userId?.toString() ?? null, phone: order.customer.phone, email: order.customer.email, reason: "AWAITING_ADMIN_CONFIRMATION" });
    } else {
      // Payment verified for an order not in PENDING_PAYMENT (idempotent/replay). Preserve prior behavior.
      await emitOrderNotification("PAYMENT_SUCCESSFUL", { orderReference: order.reference, userId: order.userId?.toString() ?? null, phone: order.customer.phone, email: order.customer.email, reason: null });
    }
  } else if (nextPaymentStatus === PAYMENT_STATUSES.FAILED) {
    try { await releasePromotionForPaymentReference(reference, "PAYMENT_FAILED"); } catch { /* best effort */ }
    await emitOrderNotification("PAYMENT_FAILED", { orderReference: order.reference, userId: order.userId?.toString() ?? null, phone: order.customer.phone, email: order.customer.email });
  } else if (nextPaymentStatus === PAYMENT_STATUSES.ABANDONED) {
    try { await releasePromotionForPaymentReference(reference, "PAYMENT_ABANDONED"); } catch { /* best effort */ }
    await emitOrderNotification("PAYMENT_FAILED", { orderReference: order.reference, userId: order.userId?.toString() ?? null, phone: order.customer.phone, email: order.customer.email, reason: "Payment was not completed." });
  }
  return { order: mapOrder(order), verified: nextPaymentStatus === PAYMENT_STATUSES.SUCCESS };
}

export async function expireStaleUnpaidOrders(options?: { olderThanMinutes?: number; limit?: number }) {
  const envExpiry = Number(process.env.UNPAID_ORDER_EXPIRY_MINUTES || 120);
  const olderThanMinutes = Math.max(15, options?.olderThanMinutes ?? (Number.isFinite(envExpiry) ? envExpiry : 120));
  const limit = Math.min(200, Math.max(1, options?.limit ?? 100));
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000);
  const candidates = await OrderModel.find({
    orderStatus: ORDER_STATUSES.PENDING_PAYMENT,
    "payment.status": { $in: [PAYMENT_STATUSES.PENDING, PAYMENT_STATUSES.FAILED, PAYMENT_STATUSES.ABANDONED] },
    createdAt: { $lte: cutoff },
  }).sort({ createdAt: 1 }).limit(limit);

  let expired = 0;
  for (const order of candidates) {
    const fresh = await OrderModel.findById(order._id);
    if (!fresh) continue;
    if (fresh.payment.status === PAYMENT_STATUSES.SUCCESS) continue;
    if (fresh.orderStatus !== ORDER_STATUSES.PENDING_PAYMENT) continue;
    // Do not expire if there is a very recent pending attempt still being verified.
    const attempts = (fresh.payment.attempts ?? []) as any[];
    const latest = attempts[attempts.length - 1];
    if (latest?.status === PAYMENT_STATUSES.PENDING && latest?.initializedAt) {
      const ageMs = Date.now() - new Date(latest.initializedAt).getTime();
      if (ageMs < 10 * 60_000) continue; // give in-flight attempt a window
    }
    fresh.orderStatus = ORDER_STATUSES.CANCELLED;
    fresh.statusHistory.push({
      status: ORDER_STATUSES.CANCELLED,
      note: `Unpaid order expired after ${olderThanMinutes} minutes`,
      actorRole: "SYSTEM",
      actorId: null as any,
      createdAt: new Date(),
    });
    await fresh.save();
    try { await releasePromotionForPaymentReference(fresh.payment.reference, "RESERVATION_EXPIRED"); } catch {}
    expired += 1;
  }
  return { expired, checked: candidates.length, olderThanMinutes };
}

export async function cancelUnpaidOrder(reference: string, actor: { userId: string }) {
  if (!actor?.userId) throw forbidden("Authentication required");
  const order = await OrderModel.findOne({ reference });
  if (!order) throw notFound("Order not found");

  const isOwner = order.userId?.toString() === actor.userId;
  if (!isOwner) throw forbidden("You do not have access to cancel this order");

  if (order.payment.status === PAYMENT_STATUSES.SUCCESS) {
    throw conflict("This order has already been paid and cannot be cancelled here");
  }

  // Expire stale unpaid order on access (configurable via UNPAID_ORDER_EXPIRY_MINUTES, default 120).
  const envExpiry = Number(process.env.UNPAID_ORDER_EXPIRY_MINUTES || 120);
  const expiryMs = Math.max(15, Number.isFinite(envExpiry) ? envExpiry : 120) * 60_000;
  if (order.orderStatus === ORDER_STATUSES.PENDING_PAYMENT && Date.now() - new Date(order.createdAt).getTime() > expiryMs) {
    const attempts = (order.payment.attempts ?? []) as any[];
    const latest = attempts[attempts.length - 1];
    const hasRecentPending = latest?.status === PAYMENT_STATUSES.PENDING && latest?.initializedAt && (Date.now() - new Date(latest.initializedAt).getTime() < 10 * 60_000);
    if (!hasRecentPending) {
      order.orderStatus = ORDER_STATUSES.CANCELLED;
      order.statusHistory.push({ status: ORDER_STATUSES.CANCELLED, note: `Unpaid order expired after ${Math.max(15, Number.isFinite(envExpiry) ? envExpiry : 120)} minutes`, actorRole: "SYSTEM", actorId: null as any, createdAt: new Date() });
      await order.save();
      try { await releasePromotionForPaymentReference(order.payment.reference, "RESERVATION_EXPIRED"); } catch {}
      return { order: mapOrder(order), expired: true };
    }
  }
  if (order.orderStatus === ORDER_STATUSES.CANCELLED) {
    return { order: mapOrder(order), alreadyCancelled: true };
  }
  if (order.orderStatus !== ORDER_STATUSES.PENDING_PAYMENT) {
    throw conflict("Only unpaid pending orders can be cancelled");
  }

  // If the latest attempt is very fresh/pending, block blind cancellation and ask user to wait/refresh verification.
  const attempts = (order.payment.attempts ?? []) as any[];
  const latest = attempts[attempts.length - 1];
  if (latest?.status === PAYMENT_STATUSES.PENDING && latest?.initializedAt) {
    const ageMs = Date.now() - new Date(latest.initializedAt).getTime();
    if (ageMs < 2 * 60_000) {
      throw conflict("A payment attempt is still being processed. Please wait a moment and refresh payment status.");
    }
  }

  order.orderStatus = ORDER_STATUSES.CANCELLED;
  order.statusHistory.push({
    status: ORDER_STATUSES.CANCELLED,
    note: "Cancelled by customer before payment completion",
    actorRole: ROLES.CUSTOMER,
    actorId: actor.userId as any,
    createdAt: new Date(),
  });
  // Mark current pending attempt as abandoned/cancelled locally (Paystack remains source of truth if it later succeeds).
  if (latest && latest.status === PAYMENT_STATUSES.PENDING) {
    latest.status = PAYMENT_STATUSES.ABANDONED;
    latest.failureReason = latest.failureReason || "Cancelled by customer before completion";
  }
  if (order.payment.status === PAYMENT_STATUSES.PENDING) {
    order.payment.status = PAYMENT_STATUSES.ABANDONED;
  }
  await order.save();
  try { await releasePromotionForPaymentReference(order.payment.reference, "PAYMENT_ABANDONED"); } catch {}
  return { order: mapOrder(order), cancelled: true };
}

export async function retryOrderPayment(reference: string, actor: { userId: string }) {
  if (!actor?.userId) throw forbidden("Authentication required");
  const order = await OrderModel.findOne({ reference });
  if (!order) throw notFound("Order not found");

  const isOwner = order.userId?.toString() === actor.userId;
  if (!isOwner) {
    throw forbidden("You do not have access to retry payment for this order");
  }

  if (order.payment.status === PAYMENT_STATUSES.SUCCESS) {
    throw conflict("This order has already been paid");
  }

  // Expire stale unpaid order on access (configurable via UNPAID_ORDER_EXPIRY_MINUTES, default 120).
  const envExpiryMinutes = Number(process.env.UNPAID_ORDER_EXPIRY_MINUTES || 120);
  const expiryWindowMs = Math.max(15, Number.isFinite(envExpiryMinutes) ? envExpiryMinutes : 120) * 60_000;
  if (order.orderStatus === ORDER_STATUSES.PENDING_PAYMENT && Date.now() - new Date(order.createdAt).getTime() > expiryWindowMs) {
    const latestAttempt = ((order.payment.attempts ?? []) as any[]).slice(-1)[0];
    const hasRecentPending = latestAttempt?.status === PAYMENT_STATUSES.PENDING && latestAttempt?.initializedAt && (Date.now() - new Date(latestAttempt.initializedAt).getTime() < 10 * 60_000);
    if (!hasRecentPending) {
      order.orderStatus = ORDER_STATUSES.CANCELLED;
      order.statusHistory.push({ status: ORDER_STATUSES.CANCELLED, note: `Unpaid order expired after ${Math.max(15, Number.isFinite(envExpiryMinutes) ? envExpiryMinutes : 120)} minutes`, actorRole: "SYSTEM", actorId: null as any, createdAt: new Date() });
      await order.save();
      try { await releasePromotionForPaymentReference(order.payment.reference, "RESERVATION_EXPIRED"); } catch {}
      throw conflict("This unpaid order has expired. Please place a new order.");
    }
  }
  if (order.orderStatus === ORDER_STATUSES.CANCELLED || order.orderStatus === ORDER_STATUSES.COMPLETED || order.orderStatus === ORDER_STATUSES.DELIVERED || order.orderStatus === ORDER_STATUSES.CUSTOMER_COLLECTED) {
    throw conflict("This order is no longer eligible for payment");
  }
  if (order.orderStatus !== ORDER_STATUSES.PENDING_PAYMENT) {
    throw conflict("Only orders awaiting payment can be retried");
  }
  if (order.totalPesewas <= 0) throw badRequest("Order total is invalid");

  // Prevent rapid duplicate retries.
  const attempts = (order.payment.attempts ?? []) as any[];
  const latest = attempts[attempts.length - 1];
  if (latest && latest.status === PAYMENT_STATUSES.PENDING && latest.initializedAt) {
    const ageMs = Date.now() - new Date(latest.initializedAt).getTime();
    if (ageMs < 60_000 && latest.authorizationUrl) {
      // Reuse recent pending attempt to avoid duplicate Paystack sessions.
      return { order: mapOrder(order), authorizationUrl: String(latest.authorizationUrl), accessCode: latest.accessCode ?? null, reused: true };
    }
  }

  const env = getEnv();
  const now = new Date();
  const oldReference = order.payment.reference;
  const newPaymentReference = makePaymentReference(order.reference);

  // Promotion reservation: move reservation to the new payment reference if a promotion exists.
  let promotionReserved = false;
  if (order.promotion) {
    const promoValidation = await validatePromotionForPricing({
      code: order.promotion.code ?? undefined,
      promotionId: order.promotion.promotionId.toString(),
      fulfilmentType: order.fulfilmentType as "DELIVERY" | "PICKUP",
      items: order.items.map((item: any) => ({
        productId: item.productId.toString(),
        categorySlug: null,
        quantity: item.quantity,
        unitPricePesewas: item.unitPricePesewas,
        finalLineTotalPesewas: Math.max(0, item.lineTotalPesewas - (item.discountPesewas * item.quantity)),
        lineTotalPesewas: item.lineTotalPesewas,
      })),
      subtotalPesewas: order.subtotalPesewas,
      deliveryFeePesewas: order.deliveryFeePesewas + (order.promotion.deliveryDiscountPesewas || 0),
      userId: order.userId?.toString() ?? null,
      now,
    });
    // Release old reservation tied to old attempt, then reserve for new reference.
    // If the promotion can no longer be reserved but the order already has a locked snapshot/amount, allow retry
    // without changing the order total.
    try { await releasePromotionForPaymentReference(oldReference, "RETRY_REPLACED"); } catch { /* best effort */ }
    try {
      await reservePromotionForCheckout({
        code: order.promotion.code ?? undefined,
        promotionId: order.promotion.promotionId.toString(),
        userId: order.userId?.toString() ?? null,
        paymentReference: newPaymentReference,
        orderId: order._id.toString(),
        orderReference: order.reference,
        fulfilmentType: order.fulfilmentType as "DELIVERY" | "PICKUP",
        items: order.items.map((item: any) => ({
          productId: item.productId.toString(),
          categorySlug: null,
          quantity: item.quantity,
          unitPricePesewas: item.unitPricePesewas,
          finalLineTotalPesewas: Math.max(0, item.lineTotalPesewas - (item.discountPesewas * item.quantity)),
          lineTotalPesewas: item.lineTotalPesewas,
        })),
        subtotalPesewas: order.subtotalPesewas,
        deliveryFeePesewas: order.deliveryFeePesewas + (order.promotion.deliveryDiscountPesewas || 0),
        now,
      });
      promotionReserved = true;
    } catch (e) {
      if (promoResultInvalidForLockedOrder(promoValidation)) {
        promotionReserved = false;
      } else {
        throw e;
      }
    }
  }

  const paystackEmail = order.customer.email?.trim() || `orders+${newPaymentReference.toLowerCase()}@bijoucaffe.com`;
  const callbackUrl = `${env.APP_BASE_URL.replace(/\/$/, "")}/checkout/verify?reference=${encodeURIComponent(newPaymentReference)}`;

  const attempt: any = {
    provider: "PAYSTACK",
    method: null,
    channel: null,
    reference: newPaymentReference,
    status: PAYMENT_STATUSES.PENDING,
    amountPesewas: order.totalPesewas,
    currency: "GHS",
    initializedAt: now,
    verifiedAt: null,
    paidAt: null,
    paystackTransactionId: null,
    authorizationUrl: null,
    accessCode: null,
    failureReason: null,
  };
  order.payment.attempts = [...((order.payment.attempts ?? []) as any[]), attempt];
  syncCurrentPaymentFromAttempt(order, attempt);
  order.payment.status = PAYMENT_STATUSES.PENDING;
  order.payment.lastVerifiedAt = null;
  order.statusHistory.push({
    status: order.orderStatus,
    note: "Payment retry initialized",
    actorRole: ROLES.CUSTOMER,
    actorId: actor.userId as any,
    createdAt: now,
  });
  await order.save();

  try {
    const init = await initializeTransaction({
      email: paystackEmail,
      amount: order.totalPesewas,
      reference: newPaymentReference,
      callbackUrl,
      metadata: {
        orderReference: order.reference,
        userId: order.userId?.toString() ?? null,
        fulfilmentType: order.fulfilmentType,
        customerName: order.customer.fullName,
        customerPhone: order.customer.phone,
        retry: true,
        custom_fields: [
          { display_name: "Order Reference", variable_name: "order_reference", value: order.reference },
          { display_name: "Fulfilment", variable_name: "fulfilment_type", value: order.fulfilmentType },
          { display_name: "Retry", variable_name: "retry", value: "true" },
        ],
      },
    });

    const storedAttempt = findAttemptByReference(order, newPaymentReference) || attempt;
    storedAttempt.reference = init.reference;
    storedAttempt.authorizationUrl = init.authorizationUrl;
    storedAttempt.accessCode = init.accessCode;
    storedAttempt.status = PAYMENT_STATUSES.PENDING;
    storedAttempt.initializedAt = now;
    storedAttempt.failureReason = null;
    syncCurrentPaymentFromAttempt(order, storedAttempt);
    order.payment.status = PAYMENT_STATUSES.PENDING;
    await order.save();

    return { order: mapOrder(order), authorizationUrl: init.authorizationUrl, accessCode: init.accessCode, reused: false };
  } catch (err) {
    if (promotionReserved) {
      try { await releasePromotionForPaymentReference(newPaymentReference, "RETRY_INIT_FAILED"); } catch { /* best effort */ }
    }
    const storedAttempt = findAttemptByReference(order, newPaymentReference) || attempt;
    storedAttempt.status = PAYMENT_STATUSES.FAILED;
    storedAttempt.failureReason = err instanceof Error ? err.message : "Payment initialization failed";
    storedAttempt.verifiedAt = new Date();
    syncCurrentPaymentFromAttempt(order, storedAttempt);
    order.payment.status = PAYMENT_STATUSES.FAILED;
    order.statusHistory.push({ status: order.orderStatus, note: "Payment retry initialization failed", actorRole: "SYSTEM", actorId: null as any, createdAt: new Date() });
    await order.save();
    throw err;
  }
}

function promoResultInvalidForLockedOrder(result: any) {
  // If promo validation failed but we already have a locked promotion snapshot on the order,
  // allow retry without re-reserving (amount stays unchanged).
  return !result?.valid;
}

export async function handlePaystackWebhook(event: any) {
  const eventType = String(event?.event || "");
  const data = event?.data || {};
  const reference = String(data?.reference || "").trim();
  if (!reference) return { ignored: true, reason: "missing_reference" };

  // Only process payment-success events. Acknowledge others to avoid noisy retries.
  if (eventType !== "charge.success") {
    return { ignored: true, reason: "unsupported_event" };
  }

  const order = await findOrderByAnyPaymentReference(reference);
  if (!order) return { ignored: true, reason: "order_not_found" };

  // Quick idempotency short-circuit (server-side verification below is still the source of truth).
  if (order.payment.status === PAYMENT_STATUSES.SUCCESS && order.payment.reference === reference) {
    // Still safe to re-run verification/idempotent path; but avoid unnecessary external call.
    return { ok: true, idempotent: true };
  }

  // Always verify with Paystack API for source-of-truth (amount/currency/status).
  // Never trust webhook payload alone to mark an order as paid.
  try {
    const result = await applyPaymentVerification(reference);
    return { ok: true, verified: result.verified, orderReference: result.order.reference };
  } catch (err: any) {
    const status = Number(err?.statusCode || err?.status || 0);
    const message = String(err?.message || "");
    // Permanent mismatches: acknowledge so Paystack does not retry forever; do not mark paid.
    if (status === 400 && /amount does not match|unexpected payment currency/i.test(message)) {
      return { ignored: true, reason: "verification_mismatch" };
    }
    if (status === 404) {
      return { ignored: true, reason: "order_not_found" };
    }
    // Transient/unknown errors (Paystack API timeout, network, etc.): surface to controller for 5xx/retry.
    throw err;
  }
}

export async function getOrderByReference(reference: string) {
  const doc = await OrderModel.findOne({ reference });
  if (!doc) throw notFound("Order not found");
  return { order: mapOrder(doc) };
}

export async function getOrderTracking(reference: string, user?: { id: string; role: string } | null, guestPhone?: string | null) {
  const doc = await OrderModel.findOne({ reference });
  if (!doc) throw notFound("Order not found");
  const isOwner = !!user?.id && doc.userId?.toString() === user.id;
  const isPrivileged = !!user?.role && [ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF, ROLES.RIDER].includes(user.role as any);
  const isGuestOrder = !doc.userId;
  if (!isOwner && !isPrivileged) {
    if (isGuestOrder) {
      const phone = String(guestPhone || "").replace(/\s+/g, "");
      const orderPhone = String(doc.customer.phone || "").replace(/\s+/g, "");
      if (!phone || phone !== orderPhone) throw forbidden("Phone verification required for guest order tracking");
    } else {
      throw forbidden("You do not have access to this order");
    }
  }
  const extras = await getDeliveryTrackingForOrder(reference);
  const tracking = { ...toPublicTracking(doc), ...extras } as any;
  if (isOwner || isPrivileged) {
    const order = user?.role === ROLES.KITCHEN_STAFF
      ? mapOrder(doc, undefined, { includeDeliveryLocation: false })
      : mapOrder(doc);
    // Only expose destination coordinates to owner/admin/manager/rider (not guest phone-verified, not kitchen).
    if (user?.role !== ROLES.KITCHEN_STAFF) {
      tracking.deliveryLocation = mapDeliveryMapLocation(doc.delivery?.mapLocation);
    }
    return { order, tracking, canViewFull: true };
  }
  return { tracking, canViewFull: false };
}

export async function getMyOrders(userId: string) {
  const docs = await OrderModel.find({ userId }).sort({ createdAt: -1 }).limit(50);
  return { orders: docs.map((doc) => mapOrder(doc)) };
}

export async function adminListOrders(query: {
  status?: string;
  paymentStatus?: string;
  fulfilmentType?: string;
  riderId?: string;
  from?: string;
  to?: string;
  search?: string;
  sort?: "newest" | "oldest" | "value_desc" | "value_asc";
  page: number;
  limit: number;
}) {
  const filter: any = {};
  if (query.status) filter.orderStatus = query.status;
  if (query.paymentStatus) filter["payment.status"] = query.paymentStatus;
  if (query.fulfilmentType) filter.fulfilmentType = query.fulfilmentType;
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = new Date(query.from);
    if (query.to) filter.createdAt.$lte = new Date(query.to);
  }
  if (query.search) {
    const q = query.search.trim();
    filter.$or = [
      { reference: { $regex: q, $options: "i" } },
      { "payment.reference": { $regex: q, $options: "i" } },
      { "customer.fullName": { $regex: q, $options: "i" } },
      { "customer.phone": { $regex: q, $options: "i" } },
      { "customer.email": { $regex: q, $options: "i" } },
    ];
  }
  if (query.riderId) {
    const riderFilter: any = { $or: [{ riderId: query.riderId }, { riderUserId: query.riderId }] };
    const deliveries = await DeliveryModel.find(riderFilter).select("orderId").lean();
    const orderIds = deliveries.map((d: any) => d.orderId);
    filter._id = { $in: orderIds };
  }

  const sortMap: Record<string, any> = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    value_desc: { totalPesewas: -1, createdAt: -1 },
    value_asc: { totalPesewas: 1, createdAt: -1 },
  };
  const sort = sortMap[query.sort || "newest"] || { createdAt: -1 };

  const skip = (query.page - 1) * query.limit;
  const [docs, total, summaryAgg] = await Promise.all([
    OrderModel.find(filter).sort(sort).skip(skip).limit(query.limit),
    OrderModel.countDocuments(filter),
    OrderModel.aggregate([
      { $group: { _id: "$orderStatus", count: { $sum: 1 } } },
    ]),
  ]);

  const counts = new Map<string, number>(summaryAgg.map((r: any) => [r._id, r.count]));
  const summary = {
    totalOrders: summaryAgg.reduce((s: number, r: any) => s + r.count, 0),
    awaitingConfirmation: counts.get(ORDER_STATUSES.AWAITING_CONFIRMATION) ?? 0,
    beingPrepared: counts.get(ORDER_STATUSES.PREPARING) ?? 0,
    readyForCollection: (counts.get(ORDER_STATUSES.READY_FOR_COLLECTION) ?? 0) + (counts.get(ORDER_STATUSES.READY_FOR_PICKUP) ?? 0),
    outForDelivery: counts.get(ORDER_STATUSES.OUT_FOR_DELIVERY) ?? 0,
    completed: (counts.get(ORDER_STATUSES.COMPLETED) ?? 0) + (counts.get(ORDER_STATUSES.DELIVERED) ?? 0) + (counts.get(ORDER_STATUSES.CUSTOMER_COLLECTED) ?? 0),
    cancelledOrFailed: (counts.get(ORDER_STATUSES.CANCELLED) ?? 0) + (counts.get(ORDER_STATUSES.DELIVERY_FAILED) ?? 0) + (counts.get(ORDER_STATUSES.PENDING_PAYMENT) ?? 0),
  };

  const orderIds = docs.map((d) => d._id);
  const deliveries = orderIds.length ? await DeliveryModel.find({ orderId: { $in: orderIds } }).lean() : [];
  const riderUserIds = deliveries.map((d: any) => d.riderUserId).filter(Boolean);
  const riderUsers = riderUserIds.length ? await UserModel.find({ _id: { $in: riderUserIds } }).select("fullName phone").lean() : [];
  const riderUserMap = new Map(riderUsers.map((u: any) => [u._id.toString(), u]));
  const deliveryByOrderId = new Map(deliveries.map((d: any) => {
    const u = d.riderUserId ? riderUserMap.get(d.riderUserId.toString()) : null;
    return [d.orderId.toString(), { ...d, riderName: u?.fullName ?? null, riderPhone: u?.phone ?? null }];
  }));

  return {
    orders: docs.map((doc) => mapOrder(doc, deliveryByOrderId.get(doc._id.toString()))),
    total,
    page: query.page,
    limit: query.limit,
    summary,
  };
}

async function buildDeliveryInfo(orderId: any) {
  const delivery = await DeliveryModel.findOne({ orderId }).lean();
  if (!delivery) return null;
  let riderName: string | null = null;
  let riderPhone: string | null = null;
  if (delivery.riderUserId) {
    const user = await UserModel.findById(delivery.riderUserId).select("fullName phone").lean();
    riderName = (user as any)?.fullName ?? null;
    riderPhone = (user as any)?.phone ?? null;
  } else if (delivery.riderId) {
    const rider = await RiderModel.findById(delivery.riderId).lean();
    if (rider?.userId) {
      const user = await UserModel.findById(rider.userId).select("fullName phone").lean();
      riderName = (user as any)?.fullName ?? null;
      riderPhone = (user as any)?.phone ?? null;
    }
  }
  return { ...delivery, riderName, riderPhone };
}

export async function adminGetOrder(referenceOrId: string) {
  const doc = await OrderModel.findOne({ $or: [{ reference: referenceOrId }, { _id: referenceOrId.match(/^[a-f0-9]{24}$/i) ? referenceOrId : undefined }] } as any);
  if (!doc) throw notFound("Order not found");
  const deliveryInfo = await buildDeliveryInfo(doc._id);
  return { order: mapOrder(doc, deliveryInfo), allowedTransitions: getAllowedTransitions(doc) };
}

export async function adminUpdateOrderNotes(reference: string, internalNotes: string | null, actor?: { id: string; role?: string; fullName?: string; email?: string }) {
  const doc = await OrderModel.findOne({ reference });
  if (!doc) throw notFound("Order not found");
  (doc as any).internalNotes = internalNotes;
  (doc as any).internalNotesUpdatedAt = new Date();
  (doc as any).internalNotesUpdatedBy = actor?.id || null;
  let actorName = actor?.fullName || actor?.email || null;
  if (!actorName && actor?.id) {
    const u = await UserModel.findById(actor.id).select("fullName email").lean();
    actorName = (u as any)?.fullName || (u as any)?.email || null;
  }
  (doc as any).internalNotesUpdatedByName = actorName;
  await doc.save();
  const deliveryInfo = await buildDeliveryInfo(doc._id);
  return { order: mapOrder(doc, deliveryInfo) };
}

function getAllowedTransitions(order: OrderDocument): OrderStatus[] {
  const s = order.orderStatus;
  const isPickup = order.fulfilmentType === FULFILMENT_TYPES.PICKUP;
  const isDelivery = order.fulfilmentType === FULFILMENT_TYPES.DELIVERY;

  const map: Partial<Record<OrderStatus, OrderStatus[]>> = {
    [ORDER_STATUSES.PENDING_PAYMENT]: [ORDER_STATUSES.CANCELLED],
    [ORDER_STATUSES.AWAITING_CONFIRMATION]: [ORDER_STATUSES.CONFIRMED, ORDER_STATUSES.CANCELLED],
    [ORDER_STATUSES.CONFIRMED]: [ORDER_STATUSES.PREPARING, ORDER_STATUSES.CANCELLED],
    [ORDER_STATUSES.PREPARING]: isPickup
      ? [ORDER_STATUSES.READY_FOR_COLLECTION, ORDER_STATUSES.CANCELLED]
      : [ORDER_STATUSES.READY_FOR_PICKUP, ORDER_STATUSES.CANCELLED],
    [ORDER_STATUSES.READY_FOR_COLLECTION]: [ORDER_STATUSES.CUSTOMER_COLLECTED, ORDER_STATUSES.COMPLETED, ORDER_STATUSES.CANCELLED],
    [ORDER_STATUSES.READY_FOR_PICKUP]: isDelivery
      ? [ORDER_STATUSES.RIDER_ASSIGNED, ORDER_STATUSES.CANCELLED]
      : [ORDER_STATUSES.CUSTOMER_COLLECTED, ORDER_STATUSES.COMPLETED, ORDER_STATUSES.CANCELLED],
    [ORDER_STATUSES.RIDER_ASSIGNED]: [ORDER_STATUSES.RIDER_ACCEPTED, ORDER_STATUSES.CANCELLED, ORDER_STATUSES.DELIVERY_FAILED],
    [ORDER_STATUSES.RIDER_ACCEPTED]: [ORDER_STATUSES.COLLECTED, ORDER_STATUSES.CANCELLED, ORDER_STATUSES.DELIVERY_FAILED],
    [ORDER_STATUSES.COLLECTED]: [ORDER_STATUSES.OUT_FOR_DELIVERY, ORDER_STATUSES.DELIVERY_FAILED],
    [ORDER_STATUSES.OUT_FOR_DELIVERY]: [ORDER_STATUSES.DELIVERED, ORDER_STATUSES.DELIVERY_FAILED],
    [ORDER_STATUSES.DELIVERED]: [ORDER_STATUSES.COMPLETED],
    [ORDER_STATUSES.DELIVERY_FAILED]: [ORDER_STATUSES.CANCELLED, ORDER_STATUSES.RIDER_ASSIGNED],
    [ORDER_STATUSES.CUSTOMER_COLLECTED]: [ORDER_STATUSES.COMPLETED],
    [ORDER_STATUSES.CANCELLED]: [],
    [ORDER_STATUSES.COMPLETED]: [],
  };
  return map[s] ?? [];
}

const KITCHEN_ALLOWED_TRANSITIONS = new Set<OrderStatus>([
  ORDER_STATUSES.PREPARING,
  ORDER_STATUSES.READY_FOR_COLLECTION,
  ORDER_STATUSES.READY_FOR_PICKUP,
]);

function assertRoleCanTransition(role: string, from: OrderStatus, to: OrderStatus) {
  if (role === ROLES.KITCHEN_STAFF) {
    const kitchenFlow: Record<string, OrderStatus[]> = {
      [ORDER_STATUSES.CONFIRMED]: [ORDER_STATUSES.PREPARING],
      [ORDER_STATUSES.PREPARING]: [ORDER_STATUSES.READY_FOR_COLLECTION, ORDER_STATUSES.READY_FOR_PICKUP],
    };
    const allowed = kitchenFlow[from] ?? [];
    if (!allowed.includes(to)) throw forbidden("Kitchen staff cannot perform this status transition");
    return;
  }
  // ADMIN/MANAGER allowed if transition is valid
  if (![ROLES.ADMIN, ROLES.MANAGER].includes(role as any)) {
    throw forbidden("You do not have permission to update order status");
  }
}

export async function updateOrderStatus(reference: string, status: OrderStatus, actor: { id: string; role: string }, note?: string) {
  const doc = await OrderModel.findOne({ reference });
  if (!doc) throw notFound("Order not found");

  if (doc.orderStatus === status) return { order: mapOrder(doc) };

  const allowed = getAllowedTransitions(doc);
  if (!allowed.includes(status)) {
    throw conflict(`Cannot transition order from ${doc.orderStatus} to ${status}`);
  }

  assertRoleCanTransition(actor.role, doc.orderStatus, status);

  const requiresPaid: OrderStatus[] = [
    ORDER_STATUSES.CONFIRMED, ORDER_STATUSES.PREPARING, ORDER_STATUSES.READY_FOR_PICKUP, ORDER_STATUSES.READY_FOR_COLLECTION,
    ORDER_STATUSES.RIDER_ASSIGNED, ORDER_STATUSES.RIDER_ACCEPTED, ORDER_STATUSES.COLLECTED, ORDER_STATUSES.OUT_FOR_DELIVERY,
    ORDER_STATUSES.DELIVERED, ORDER_STATUSES.COMPLETED, ORDER_STATUSES.CUSTOMER_COLLECTED,
  ];
  if (requiresPaid.includes(status) && doc.payment.status !== PAYMENT_STATUSES.SUCCESS) {
    throw conflict("Order payment must be verified before advancing to this status");
  }

  if ((status === ORDER_STATUSES.CANCELLED || status === ORDER_STATUSES.DELIVERY_FAILED) && !note?.trim()) {
    throw badRequest("A reason is required when cancelling or marking delivery failed");
  }

  const previousStatus = doc.orderStatus;
  const historyEntry = {
    status,
    note: note?.trim() || null,
    actorRole: actor.role,
    actorId: actor.id as any,
    createdAt: new Date(),
  };
  const updated = await OrderModel.findOneAndUpdate(
    { _id: doc._id, orderStatus: previousStatus },
    { $set: { orderStatus: status }, $push: { statusHistory: historyEntry } },
    { new: true }
  );
  if (!updated) throw conflict("Order status changed. Please refresh and try again.");
  if (status === ORDER_STATUSES.READY_FOR_PICKUP && updated.fulfilmentType === FULFILMENT_TYPES.DELIVERY) {
    try { await ensureDeliveryForOrder(String(updated._id), { id: actor.id, role: actor.role }); } catch {}
  }
  const notificationMap: Partial<Record<OrderStatus, "ORDER_CONFIRMED" | "ORDER_PREPARING" | "READY_FOR_PICKUP" | "RIDER_ASSIGNED" | "OUT_FOR_DELIVERY" | "ORDER_DELIVERED" | "ORDER_CANCELLED" | "DELIVERY_FAILED">> = {
    [ORDER_STATUSES.CONFIRMED]: "ORDER_CONFIRMED",
    [ORDER_STATUSES.PREPARING]: "ORDER_PREPARING",
    [ORDER_STATUSES.READY_FOR_PICKUP]: "READY_FOR_PICKUP",
    [ORDER_STATUSES.READY_FOR_COLLECTION]: "READY_FOR_PICKUP",
    [ORDER_STATUSES.RIDER_ASSIGNED]: "RIDER_ASSIGNED",
    [ORDER_STATUSES.OUT_FOR_DELIVERY]: "OUT_FOR_DELIVERY",
    [ORDER_STATUSES.DELIVERED]: "ORDER_DELIVERED",
    [ORDER_STATUSES.CANCELLED]: "ORDER_CANCELLED",
    [ORDER_STATUSES.DELIVERY_FAILED]: "DELIVERY_FAILED",
  };
  const evt = notificationMap[status];
  if (evt) await emitOrderNotification(evt, { orderReference: updated.reference, userId: updated.userId?.toString() ?? null, phone: updated.customer.phone, email: updated.customer.email, reason: note?.trim() || null });
  return { order: mapOrder(updated) };
}

export async function kitchenUpdateOrderStatus(reference: string, status: OrderStatus, actor: { id: string; role: string }, note?: string) {
  if (!KITCHEN_ALLOWED_TRANSITIONS.has(status)) {
    throw forbidden("Kitchen can only update preparation statuses");
  }
  const result = await updateOrderStatus(reference, status, actor, note);
  if (result?.order?.delivery) result.order.delivery.mapLocation = null;
  return result;
}

export async function kitchenListOrders() {
  // Kitchen must only receive officially confirmed/dispatched orders.
  const statuses = [
    ORDER_STATUSES.CONFIRMED,
    ORDER_STATUSES.PREPARING,
    ORDER_STATUSES.READY_FOR_COLLECTION,
    ORDER_STATUSES.READY_FOR_PICKUP,
  ];
  const docs = await OrderModel.find({
    orderStatus: { $in: statuses },
    "payment.status": PAYMENT_STATUSES.SUCCESS,
  }).sort({ createdAt: 1 }).limit(100);
  return { orders: docs.map((doc) => mapOrder(doc, undefined, { includeDeliveryLocation: false })) };
}

export async function reconcileStalePendingPayments(options?: { olderThanMinutes?: number; limit?: number }) {
  const olderThanMinutes = Math.max(5, options?.olderThanMinutes ?? 30);
  const limit = Math.min(100, Math.max(1, options?.limit ?? 20));
  const cutoff = new Date(Date.now() - olderThanMinutes * 60_000);

  const orders = await OrderModel.find({
    "payment.status": PAYMENT_STATUSES.PENDING,
    orderStatus: ORDER_STATUSES.PENDING_PAYMENT,
    updatedAt: { $lt: cutoff },
  }).sort({ updatedAt: 1 }).limit(limit);

  const results: Array<{ reference: string; paymentReference: string; status: string; error?: string }> = [];
  for (const order of orders) {
    const ref = order.payment.reference;
    if (!ref) continue;
    try {
      const out = await applyPaymentVerification(ref);
      results.push({ reference: order.reference, paymentReference: ref, status: out.order.payment.status });
    } catch (err: any) {
      results.push({ reference: order.reference, paymentReference: ref, status: "ERROR", error: err?.message || "Verification failed" });
    }
  }

  return { checked: results.length, olderThanMinutes, results };
}

export async function getAdminDashboardStats(from?: string, to?: string) {
  const match: any = {};
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = new Date(from);
    if (to) match.createdAt.$lte = new Date(to);
  }

  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  const [totalOrders, todaysOrders, activeOrders, completedOrders, cancelledOrders, pendingPayments, revenueAgg, avgAgg, recentOrders, popularItems, statusDist, dailyRevenue, dailyOrders, kitchenActive] = await Promise.all([
    OrderModel.countDocuments(match),
    OrderModel.countDocuments({ ...match, createdAt: { $gte: startOfToday, $lte: endOfToday } }),
    OrderModel.countDocuments({ ...match, orderStatus: { $in: [ORDER_STATUSES.AWAITING_CONFIRMATION, ORDER_STATUSES.CONFIRMED, ORDER_STATUSES.PREPARING, ORDER_STATUSES.READY_FOR_COLLECTION, ORDER_STATUSES.READY_FOR_PICKUP, ORDER_STATUSES.RIDER_ASSIGNED, ORDER_STATUSES.RIDER_ACCEPTED, ORDER_STATUSES.COLLECTED, ORDER_STATUSES.OUT_FOR_DELIVERY] } }),
    OrderModel.countDocuments({ ...match, orderStatus: { $in: [ORDER_STATUSES.COMPLETED, ORDER_STATUSES.DELIVERED, ORDER_STATUSES.CUSTOMER_COLLECTED] } }),
    OrderModel.countDocuments({ ...match, orderStatus: ORDER_STATUSES.CANCELLED }),
    OrderModel.countDocuments({ ...match, "payment.status": { $in: [PAYMENT_STATUSES.PENDING] } }),
    OrderModel.aggregate([
      { $match: { ...match, "payment.status": PAYMENT_STATUSES.SUCCESS, ...(match.createdAt ? {} : {}), createdAt: { $gte: startOfToday, $lte: endOfToday } } },
      { $group: { _id: null, total: { $sum: "$totalPesewas" } } },
    ]),
    OrderModel.aggregate([
      { $match: { ...match, "payment.status": PAYMENT_STATUSES.SUCCESS } },
      { $group: { _id: null, avg: { $avg: "$totalPesewas" }, count: { $sum: 1 } } },
    ]),
    OrderModel.find(match).sort({ createdAt: -1 }).limit(8),
    OrderModel.aggregate([
      { $match: { ...match, "payment.status": PAYMENT_STATUSES.SUCCESS } },
      { $unwind: "$items" },
      { $group: { _id: "$items.name", quantity: { $sum: "$items.quantity" }, revenuePesewas: { $sum: "$items.finalLineTotalPesewas" } } },
      { $sort: { quantity: -1 } },
      { $limit: 5 },
    ]),
    OrderModel.aggregate([
      { $match: match },
      { $group: { _id: "$orderStatus", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    OrderModel.aggregate([
      { $match: { ...match, "payment.status": PAYMENT_STATUSES.SUCCESS } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, revenuePesewas: { $sum: "$totalPesewas" } } },
      { $sort: { _id: -1 } },
      { $limit: 14 },
      { $sort: { _id: 1 } },
    ]),
    OrderModel.aggregate([
      { $match: match },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
      { $sort: { _id: -1 } },
      { $limit: 14 },
      { $sort: { _id: 1 } },
    ]),
    OrderModel.countDocuments({ orderStatus: { $in: [ORDER_STATUSES.CONFIRMED, ORDER_STATUSES.PREPARING, ORDER_STATUSES.READY_FOR_COLLECTION, ORDER_STATUSES.READY_FOR_PICKUP] }, "payment.status": PAYMENT_STATUSES.SUCCESS }),
  ]);

  return {
    stats: {
      totalOrders,
      todaysOrders,
      activeOrders,
      completedOrders,
      cancelledOrders,
      pendingPayments,
      todaysRevenuePesewas: revenueAgg[0]?.total ?? 0,
      averageOrderValuePesewas: Math.round(avgAgg[0]?.avg ?? 0),
      kitchenActiveOrders: kitchenActive,
    },
    recentOrders: recentOrders.map((doc) => mapOrder(doc)),
    popularItems: popularItems.map((i: any) => ({ name: i._id, quantity: i.quantity, revenuePesewas: i.revenuePesewas })),
    statusDistribution: statusDist.map((s: any) => ({ status: s._id, count: s.count })),
    dailyRevenue: dailyRevenue.map((d: any) => ({ date: d._id, revenuePesewas: d.revenuePesewas })),
    dailyOrders: dailyOrders.map((d: any) => ({ date: d._id, count: d.count })),
  };
}
