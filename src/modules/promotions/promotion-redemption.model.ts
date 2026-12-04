import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export const PROMOTION_REDEMPTION_STATUSES = ["RESERVED", "APPLIED", "RELEASED", "FAILED"] as const;
export type PromotionRedemptionStatus = (typeof PROMOTION_REDEMPTION_STATUSES)[number];

export interface PromotionRedemptionDoc {
  promotionId: Types.ObjectId;
  customerId: Types.ObjectId | null;
  orderId: Types.ObjectId | null;
  orderReference: string | null;
  paymentReference: string | null;
  codeUsed: string | null;
  discountPesewas: number;
  deliveryDiscountPesewas: number;
  status: PromotionRedemptionStatus;
  reservedAt: Date | null;
  finalizedAt: Date | null;
  releasedAt: Date | null;
  releaseReason: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PromotionRedemptionDocument = HydratedDocument<PromotionRedemptionDoc>;

const redemptionSchema = new Schema<PromotionRedemptionDoc>(
  {
    promotionId: { type: Schema.Types.ObjectId, ref: "Promotion", required: true, index: true },
    customerId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    orderId: { type: Schema.Types.ObjectId, ref: "Order", default: null, index: true },
    orderReference: { type: String, default: null, index: true },
    paymentReference: { type: String, default: null, index: true },
    codeUsed: { type: String, default: null },
    discountPesewas: { type: Number, required: true, min: 0 },
    deliveryDiscountPesewas: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: PROMOTION_REDEMPTION_STATUSES, default: "RESERVED", index: true },
    reservedAt: { type: Date, default: null },
    finalizedAt: { type: Date, default: null },
    releasedAt: { type: Date, default: null },
    releaseReason: { type: String, default: null },
    metadata: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

redemptionSchema.index({ promotionId: 1, status: 1, createdAt: -1 });
redemptionSchema.index({ paymentReference: 1, promotionId: 1 }, { unique: true, sparse: true });

export const PromotionRedemptionModel: Model<PromotionRedemptionDoc> =
  (mongoose.models.PromotionRedemption as Model<PromotionRedemptionDoc>) ||
  mongoose.model<PromotionRedemptionDoc>("PromotionRedemption", redemptionSchema);
