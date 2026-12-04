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
import { DeliveryModel } from "../deliveries/delivery.model.js";
import { RiderModel } from "../riders/rider.model.js";
import { UserModel } from "../users/user.model.js";
import { initializeTransaction, verifyTransaction } from "../payments/paystack.service.js";
import { OrderModel, type OrderDocument } from "./order.model.js";
import { emitOrderNotification } from "../notifications/notification.service.js";
import { ensureDeliveryForOrder, getDeliveryTrackingForOrder } from "../deliveries/delivery.service.js";
import { finalizePromotionForPaymentReference, findBestAutomaticPromotion, releasePromotionForPaymentReference, reservePromotionForCheckout, validatePromotionForPricing } from "../promotions/promotion.service.js";

function mapOrder(doc: OrderDocument, deliveryInfo?: any): Order {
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
          mapLocation: doc.delivery.mapLocation ?? null,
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

export async function createCheckout(input: CreateCheckoutInput, userId?: string | null): Promise<CheckoutInitResponse> {
  const env = getEnv();
  const now = new Date();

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
          mapLocation: input.delivery?.mapLocation ?? null,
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

    doc.payment.reference = init.reference;
    doc.payment.authorizationUrl = init.authorizationUrl;
    doc.payment.accessCode = init.accessCode;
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
    doc.payment.status = PAYMENT_STATUSES.FAILED;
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
  const order = await OrderModel.findOne({ "payment.reference": reference });
  if (!order) throw notFound("Order not found for payment reference");

  const verification = await verifyTransaction(reference);
  if (verification.currency !== "GHS") throw badRequest("Unexpected payment currency");
  if (verification.amount !== order.totalPesewas) {
    throw badRequest("Payment amount does not match order total");
  }

  const nextPaymentStatus = paymentStatusFromPaystack(verification.status);
  const alreadySuccess = order.payment.status === PAYMENT_STATUSES.SUCCESS;

  // Idempotent: never downgrade a successful payment
  if (alreadySuccess) {
    order.payment.lastVerifiedAt = new Date();
    if (!order.payment.paystackTransactionId && verification.transactionId) {
      order.payment.paystackTransactionId = verification.transactionId;
    }
    await order.save();
    try { await finalizePromotionForPaymentReference(reference); } catch { /* best effort */ }
    return { order: mapOrder(order), verified: true };
  }

  order.payment.status = nextPaymentStatus;
  order.payment.channel = verification.channel ?? verification.authorization?.channel ?? order.payment.channel;
  order.payment.method = verification.channel ?? order.payment.method;
  order.payment.paystackTransactionId = verification.transactionId ?? order.payment.paystackTransactionId;
  order.payment.lastVerifiedAt = new Date();

  if (nextPaymentStatus === PAYMENT_STATUSES.SUCCESS) {
    order.payment.paidAt = verification.paidAt ? new Date(verification.paidAt) : new Date();
    if (order.orderStatus === ORDER_STATUSES.PENDING_PAYMENT) {
      order.orderStatus = ORDER_STATUSES.AWAITING_CONFIRMATION;
      order.statusHistory.push({
        status: ORDER_STATUSES.AWAITING_CONFIRMATION,
        note: "Payment verified via Paystack",
        actorRole: "SYSTEM",
        actorId: null as any,
        createdAt: new Date(),
      });
    }
  } else if (nextPaymentStatus === PAYMENT_STATUSES.FAILED) {
    order.statusHistory.push({
      status: order.orderStatus,
      note: "Payment failed",
      actorRole: "SYSTEM",
      actorId: null as any,
      createdAt: new Date(),
    });
  } else if (nextPaymentStatus === PAYMENT_STATUSES.ABANDONED) {
    order.statusHistory.push({
      status: order.orderStatus,
      note: "Payment abandoned",
      actorRole: "SYSTEM",
      actorId: null as any,
      createdAt: new Date(),
    });
  }

  await order.save();
  if (nextPaymentStatus === PAYMENT_STATUSES.SUCCESS) {
    try { await finalizePromotionForPaymentReference(reference); } catch { /* best effort */ }
    await emitOrderNotification("PAYMENT_SUCCESSFUL", { orderReference: order.reference, userId: order.userId?.toString() ?? null, phone: order.customer.phone, email: order.customer.email });
  } else if (nextPaymentStatus === PAYMENT_STATUSES.FAILED) {
    try { await releasePromotionForPaymentReference(reference, "PAYMENT_FAILED"); } catch { /* best effort */ }
  } else if (nextPaymentStatus === PAYMENT_STATUSES.ABANDONED) {
    try { await releasePromotionForPaymentReference(reference, "PAYMENT_ABANDONED"); } catch { /* best effort */ }
  }
  return { order: mapOrder(order), verified: nextPaymentStatus === PAYMENT_STATUSES.SUCCESS };
}

export async function handlePaystackWebhook(event: any) {
  const eventType = String(event?.event || "");
  const data = event?.data || {};
  const reference = String(data?.reference || "");
  if (!reference) return { ignored: true };

  const order = await OrderModel.findOne({ "payment.reference": reference });
  if (!order) return { ignored: true };

  // Always verify with Paystack API for source-of-truth
  try {
    await applyPaymentVerification(reference);
  } catch {
    // If verify call fails, still apply safe state from webhook where possible
    if (eventType === "charge.success") {
      if (order.payment.status !== PAYMENT_STATUSES.SUCCESS) {
        order.payment.status = PAYMENT_STATUSES.SUCCESS;
        order.payment.paidAt = data?.paid_at ? new Date(data.paid_at) : new Date();
        order.payment.channel = data?.channel ?? order.payment.channel;
        order.payment.method = data?.channel ?? order.payment.method;
        order.payment.paystackTransactionId = data?.id ? String(data.id) : order.payment.paystackTransactionId;
        if (Number(data?.amount) === order.totalPesewas && order.orderStatus === ORDER_STATUSES.PENDING_PAYMENT) {
          order.orderStatus = ORDER_STATUSES.AWAITING_CONFIRMATION;
          order.statusHistory.push({
            status: ORDER_STATUSES.AWAITING_CONFIRMATION,
            note: "Payment confirmed via Paystack webhook",
            actorRole: "SYSTEM",
            actorId: null as any,
            createdAt: new Date(),
          });
        }
        await order.save();
        if (Number(data?.amount) === order.totalPesewas) {
          try { await finalizePromotionForPaymentReference(reference); } catch { /* best effort */ }
        }
      }
    }
  }

  return { ok: true };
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
  const tracking = { ...toPublicTracking(doc), ...extras };
  if (isOwner || isPrivileged) return { order: mapOrder(doc), tracking, canViewFull: true };
  return { tracking, canViewFull: false };
}

export async function getMyOrders(userId: string) {
  const docs = await OrderModel.find({ userId }).sort({ createdAt: -1 }).limit(50);
  return { orders: docs.map(mapOrder) };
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

  doc.orderStatus = status;
  doc.statusHistory.push({
    status,
    note: note?.trim() || null,
    actorRole: actor.role,
    actorId: actor.id as any,
    createdAt: new Date(),
  });
  await doc.save();
  if (status === ORDER_STATUSES.READY_FOR_PICKUP && doc.fulfilmentType === FULFILMENT_TYPES.DELIVERY) {
    try { await ensureDeliveryForOrder(String(doc._id), { id: actor.id, role: actor.role }); } catch {}
  }
  const notificationMap: Partial<Record<OrderStatus, "ORDER_CONFIRMED" | "ORDER_PREPARING" | "READY_FOR_PICKUP" | "RIDER_ASSIGNED" | "OUT_FOR_DELIVERY" | "ORDER_DELIVERED">> = {
    [ORDER_STATUSES.CONFIRMED]: "ORDER_CONFIRMED",
    [ORDER_STATUSES.PREPARING]: "ORDER_PREPARING",
    [ORDER_STATUSES.READY_FOR_PICKUP]: "READY_FOR_PICKUP",
    [ORDER_STATUSES.READY_FOR_COLLECTION]: "READY_FOR_PICKUP",
    [ORDER_STATUSES.RIDER_ASSIGNED]: "RIDER_ASSIGNED",
    [ORDER_STATUSES.OUT_FOR_DELIVERY]: "OUT_FOR_DELIVERY",
    [ORDER_STATUSES.DELIVERED]: "ORDER_DELIVERED",
  };
  const evt = notificationMap[status];
  if (evt) await emitOrderNotification(evt, { orderReference: doc.reference, userId: doc.userId?.toString() ?? null, phone: doc.customer.phone, email: doc.customer.email });
  return { order: mapOrder(doc) };
}

export async function kitchenUpdateOrderStatus(reference: string, status: OrderStatus, actor: { id: string; role: string }, note?: string) {
  if (!KITCHEN_ALLOWED_TRANSITIONS.has(status)) {
    throw forbidden("Kitchen can only update preparation statuses");
  }
  return updateOrderStatus(reference, status, actor, note);
}

export async function kitchenListOrders() {
  const statuses = [
    ORDER_STATUSES.AWAITING_CONFIRMATION,
    ORDER_STATUSES.CONFIRMED,
    ORDER_STATUSES.PREPARING,
    ORDER_STATUSES.READY_FOR_COLLECTION,
    ORDER_STATUSES.READY_FOR_PICKUP,
  ];
  const docs = await OrderModel.find({
    orderStatus: { $in: statuses },
    "payment.status": PAYMENT_STATUSES.SUCCESS,
  }).sort({ createdAt: 1 }).limit(100);
  return { orders: docs.map(mapOrder) };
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
      { $sort: { _id: 1 } },
      { $limit: 14 },
    ]),
    OrderModel.aggregate([
      { $match: match },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
      { $limit: 14 },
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
    recentOrders: recentOrders.map(mapOrder),
    popularItems: popularItems.map((i: any) => ({ name: i._id, quantity: i.quantity, revenuePesewas: i.revenuePesewas })),
    statusDistribution: statusDist.map((s: any) => ({ status: s._id, count: s.count })),
    dailyRevenue: dailyRevenue.map((d: any) => ({ date: d._id, revenuePesewas: d.revenuePesewas })),
    dailyOrders: dailyOrders.map((d: any) => ({ date: d._id, count: d.count })),
  };
}
