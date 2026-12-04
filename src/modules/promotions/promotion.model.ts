import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  PROMOTION_DISCOUNT_TYPES,
  PROMOTION_FULFILMENT,
  PROMOTION_SCOPES,
  PROMOTION_STATUSES,
  type PromotionDiscountType,
  type PromotionFulfilment,
  type PromotionScope,
  type PromotionStatus,
} from "@bijou/shared";

export interface PromotionDoc {
  name: string;
  code: string | null;
  description: string | null;
  bannerImage: string | null;
  discountType: PromotionDiscountType;
  discountValue: number;
  maxDiscountPesewas: number | null;
  minSubtotalPesewas: number;
  scope: PromotionScope;
  eligibleProductIds: Types.ObjectId[];
  eligibleCategorySlugs: string[];
  excludedProductIds: Types.ObjectId[];
  startsAt: Date | null;
  endsAt: Date | null;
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
  archivedAt: Date | null;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PromotionDocument = HydratedDocument<PromotionDoc>;

const promotionSchema = new Schema<PromotionDoc>(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    code: { type: String, default: null, trim: true, uppercase: true, maxlength: 40, index: true },
    description: { type: String, default: null, maxlength: 1000 },
    bannerImage: { type: String, default: null, maxlength: 500 },
    discountType: { type: String, enum: PROMOTION_DISCOUNT_TYPES, required: true },
    discountValue: { type: Number, required: true, min: 0 },
    maxDiscountPesewas: { type: Number, default: null, min: 0 },
    minSubtotalPesewas: { type: Number, default: 0, min: 0 },
    scope: { type: String, enum: PROMOTION_SCOPES, default: "ORDER" },
    eligibleProductIds: [{ type: Schema.Types.ObjectId, ref: "Product" }],
    eligibleCategorySlugs: [{ type: String, trim: true }],
    excludedProductIds: [{ type: Schema.Types.ObjectId, ref: "Product" }],
    startsAt: { type: Date, default: null, index: true },
    endsAt: { type: Date, default: null, index: true },
    maxRedemptions: { type: Number, default: null, min: 1 },
    maxRedemptionsPerCustomer: { type: Number, default: null, min: 1 },
    newCustomersOnly: { type: Boolean, default: false },
    firstOrderOnly: { type: Boolean, default: false },
    fulfilmentType: { type: String, enum: PROMOTION_FULFILMENT, default: "ALL" },
    isAutomatic: { type: Boolean, default: false, index: true },
    canCombineWithOtherPromotions: { type: Boolean, default: false },
    canCombineWithEventDiscounts: { type: Boolean, default: true },
    status: { type: String, enum: PROMOTION_STATUSES, default: "DRAFT", index: true },
    usageCount: { type: Number, default: 0, min: 0 },
    archivedAt: { type: Date, default: null, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
  },
  { timestamps: true },
);

promotionSchema.index({ code: 1, status: 1 });
promotionSchema.index({ status: 1, isAutomatic: 1, startsAt: 1, endsAt: 1 });

export const PromotionModel: Model<PromotionDoc> =
  (mongoose.models.Promotion as Model<PromotionDoc>) || mongoose.model<PromotionDoc>("Promotion", promotionSchema);
