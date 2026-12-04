import type { PromotionDiscountType, PromotionFulfilment, PromotionScope, PromotionStatus } from "../schemas/promotion.js";

export interface Promotion {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
  bannerImage: string | null;
  discountType: PromotionDiscountType;
  discountValue: number;
  maxDiscountPesewas: number | null;
  minSubtotalPesewas: number;
  scope: PromotionScope;
  eligibleProductIds: string[];
  eligibleCategorySlugs: string[];
  excludedProductIds: string[];
  startsAt: string | null;
  endsAt: string | null;
  maxRedemptions: number | null;
  maxRedemptionsPerCustomer: number | null;
  newCustomersOnly: boolean;
  firstOrderOnly: boolean;
  fulfilmentType: PromotionFulfilment;
  isAutomatic: boolean;
  canCombineWithOtherPromotions: boolean;
  canCombineWithEventDiscounts: boolean;
  status: PromotionStatus;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PromotionRedemption {
  id: string;
  promotionId: string;
  promotionName?: string | null;
  promotionCode?: string | null;
  customerId: string | null;
  orderId: string | null;
  orderReference: string | null;
  codeUsed: string | null;
  discountPesewas: number;
  status: "RESERVED" | "APPLIED" | "RELEASED" | "FAILED";
  createdAt: string;
  updatedAt: string;
}

export interface PromotionValidationResult {
  valid: boolean;
  promotion?: Pick<Promotion, "id" | "name" | "code" | "discountType" | "discountValue" | "maxDiscountPesewas" | "scope" | "isAutomatic">;
  discountPesewas: number;
  deliveryDiscountPesewas: number;
  message: string;
}

export interface PromotionAnalytics {
  promotionId: string;
  totalSuccessfulRedemptions: number;
  pendingReservations: number;
  failedOrReleased: number;
  totalDiscountGrantedPesewas: number;
  remainingCapacity: number | null;
  recentRedemptions: PromotionRedemption[];
  redemptionsByDate: Array<{ date: string; count: number; discountPesewas: number }>;
}
