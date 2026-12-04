import { z } from "zod";

export const PROMOTION_STATUSES = ["DRAFT", "SCHEDULED", "ACTIVE", "EXPIRED", "DISABLED", "ARCHIVED"] as const;
export type PromotionStatus = (typeof PROMOTION_STATUSES)[number];

export const PROMOTION_DISCOUNT_TYPES = ["PERCENTAGE", "FIXED_AMOUNT", "FREE_DELIVERY"] as const;
export type PromotionDiscountType = (typeof PROMOTION_DISCOUNT_TYPES)[number];

export const PROMOTION_SCOPES = ["ORDER", "PRODUCT", "CATEGORY"] as const;
export type PromotionScope = (typeof PROMOTION_SCOPES)[number];

export const PROMOTION_FULFILMENT = ["ALL", "DELIVERY", "PICKUP"] as const;
export type PromotionFulfilment = (typeof PROMOTION_FULFILMENT)[number];

export const promotionSchema = z.object({
  name: z.string().trim().min(2).max(160),
  code: z.string().trim().toUpperCase().min(2).max(40).regex(/^[A-Z0-9_-]+$/).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  bannerImage: z.string().trim().max(500).nullable().optional(),
  discountType: z.enum(PROMOTION_DISCOUNT_TYPES),
  discountValue: z.number().int().min(0),
  maxDiscountPesewas: z.number().int().min(0).nullable().optional(),
  minSubtotalPesewas: z.number().int().min(0).default(0),
  scope: z.enum(PROMOTION_SCOPES).default("ORDER"),
  eligibleProductIds: z.array(z.string().trim().min(1)).default([]),
  eligibleCategorySlugs: z.array(z.string().trim().min(1)).default([]),
  excludedProductIds: z.array(z.string().trim().min(1)).default([]),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  maxRedemptions: z.number().int().min(1).nullable().optional(),
  maxRedemptionsPerCustomer: z.number().int().min(1).nullable().optional(),
  newCustomersOnly: z.boolean().default(false),
  firstOrderOnly: z.boolean().default(false),
  fulfilmentType: z.enum(PROMOTION_FULFILMENT).default("ALL"),
  isAutomatic: z.boolean().default(false),
  canCombineWithOtherPromotions: z.boolean().default(false),
  canCombineWithEventDiscounts: z.boolean().default(true),
  status: z.enum(PROMOTION_STATUSES).default("DRAFT"),
}).superRefine((v, ctx) => {
  if (v.discountType === "PERCENTAGE" && v.discountValue > 100) ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Percentage discount cannot exceed 100" });
  if (v.discountType !== "FREE_DELIVERY" && v.discountValue <= 0) ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Discount value must be greater than 0" });
  if (v.discountType === "FREE_DELIVERY") { /* value ignored */ }
  if (v.startsAt && v.endsAt && new Date(v.startsAt) >= new Date(v.endsAt)) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End date must be after start date" });
  if (v.scope === "PRODUCT" && v.eligibleProductIds.length === 0) ctx.addIssue({ code: "custom", path: ["eligibleProductIds"], message: "Select at least one eligible product" });
  if (v.scope === "CATEGORY" && v.eligibleCategorySlugs.length === 0) ctx.addIssue({ code: "custom", path: ["eligibleCategorySlugs"], message: "Select at least one eligible category" });
  if (!v.isAutomatic && !v.code) ctx.addIssue({ code: "custom", path: ["code"], message: "Promo code is required for non-automatic promotions" });
});

export const promotionValidateSchema = z.object({
  code: z.string().trim().min(1).max(40).optional(),
  promotionId: z.string().trim().min(1).optional(),
  items: z.array(z.object({
    productId: z.string().min(1),
    quantity: z.number().int().min(1).max(50),
    selectedOptionIds: z.array(z.string()).default([]),
  })).min(1).max(100),
  fulfilmentType: z.enum(["DELIVERY", "PICKUP"]),
  subtotalPesewas: z.number().int().min(0).optional(),
  deliveryFeePesewas: z.number().int().min(0).optional(),
}).superRefine((v, ctx) => {
  if (!v.code && !v.promotionId) ctx.addIssue({ code: "custom", path: ["code"], message: "Promo code or promotion id is required" });
});

export type PromotionInput = z.infer<typeof promotionSchema>;
export type PromotionValidateInput = z.infer<typeof promotionValidateSchema>;
