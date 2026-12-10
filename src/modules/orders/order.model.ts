import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import {
  FULFILMENT_TYPES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  type FulfilmentType,
  type OrderStatus,
  type PaymentStatus,
} from "@bijou/shared";

export interface OrderItemCustomizationDoc {
  groupId: string;
  groupName: string;
  optionId: string;
  optionLabel: string;
  priceDeltaPesewas: number;
}

export interface OrderItemDoc {
  productId: Types.ObjectId;
  slug: string;
  name: string;
  image: string | null;
  quantity: number;
  unitPricePesewas: number;
  basePricePesewas: number;
  customizationTotalPesewas: number;
  lineTotalPesewas: number;
  discountPesewas: number;
  promotionDiscountPesewas: number;
  finalLineTotalPesewas: number;
  selections: OrderItemCustomizationDoc[];
  specialInstructions: string | null;
  appliedEventSlug: string | null;
}

export interface OrderStatusHistoryDoc {
  status: OrderStatus;
  note: string | null;
  actorRole: string | null;
  actorId: Types.ObjectId | null;
  createdAt: Date;
}

export interface DeliveryMapLocationDoc {
  lat: number;
  lng: number;
  accuracy: number | null;
  source: "GPS" | "MAP" | null;
  capturedAt: Date | null;
  label: string | null;
}

export interface DeliveryDetailsDoc {
  address: string;
  region: string | null;
  city: string | null;
  area: string | null;
  landmark: string | null;
  instructions: string | null;
  mapLocation: DeliveryMapLocationDoc | null;
}

export interface PickupDetailsDoc {
  location: string;
  pickupTime: string | null;
}

export interface PaymentRefundDoc {
  refundId: string | null;
  amountPesewas: number;
  reason: string | null;
  status: string;
  gatewayResponse: unknown;
  createdAt: Date;
  createdBy: Types.ObjectId | null;
}

export interface PaymentAttemptDoc {
  provider: "PAYSTACK";
  method: string | null;
  channel: string | null;
  reference: string;
  status: PaymentStatus;
  amountPesewas: number;
  currency: "GHS";
  initializedAt: Date | null;
  verifiedAt: Date | null;
  paidAt: Date | null;
  paystackTransactionId: string | null;
  authorizationUrl: string | null;
  accessCode: string | null;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentDoc {
  provider: "PAYSTACK";
  method: string | null;
  channel: string | null;
  reference: string;
  status: PaymentStatus;
  amountPesewas: number;
  currency: "GHS";
  paidAt: Date | null;
  paystackTransactionId: string | null;
  authorizationUrl: string | null;
  accessCode: string | null;
  lastVerifiedAt: Date | null;
  refunds?: PaymentRefundDoc[];
  attempts?: PaymentAttemptDoc[];
}

export interface OrderPromotionDoc {
  promotionId: Types.ObjectId;
  name: string;
  code: string | null;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_DELIVERY";
  discountValue: number;
  discountPesewas: number;
  deliveryDiscountPesewas: number;
}

export interface OrderDoc {
  reference: string;
  userId: Types.ObjectId | null;
  customer: {
    fullName: string;
    phone: string;
    email: string | null;
  };
  fulfilmentType: FulfilmentType;
  delivery: DeliveryDetailsDoc | null;
  pickup: PickupDetailsDoc | null;
  items: OrderItemDoc[];
  subtotalPesewas: number;
  discountTotalPesewas: number;
  deliveryFeePesewas: number;
  totalPesewas: number;
  currency: "GHS";
  promotion: OrderPromotionDoc | null;
  payment: PaymentDoc;
  orderStatus: OrderStatus;
  statusHistory: OrderStatusHistoryDoc[];
  internalNotes: string | null;
  internalNotesUpdatedAt: Date | null;
  internalNotesUpdatedBy: Types.ObjectId | null;
  internalNotesUpdatedByName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type OrderDocument = HydratedDocument<OrderDoc>;

const selectionSchema = new Schema<OrderItemCustomizationDoc>(
  {
    groupId: { type: String, required: true },
    groupName: { type: String, required: true },
    optionId: { type: String, required: true },
    optionLabel: { type: String, required: true },
    priceDeltaPesewas: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const itemSchema = new Schema<OrderItemDoc>(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    slug: { type: String, required: true },
    name: { type: String, required: true },
    image: { type: String, default: null },
    quantity: { type: Number, required: true, min: 1 },
    unitPricePesewas: { type: Number, required: true, min: 0 },
    basePricePesewas: { type: Number, required: true, min: 0 },
    customizationTotalPesewas: { type: Number, required: true, min: 0 },
    lineTotalPesewas: { type: Number, required: true, min: 0 },
    discountPesewas: { type: Number, required: true, min: 0 },
    promotionDiscountPesewas: { type: Number, required: true, min: 0, default: 0 },
    finalLineTotalPesewas: { type: Number, required: true, min: 0 },
    selections: { type: [selectionSchema], default: [] },
    specialInstructions: { type: String, default: null },
    appliedEventSlug: { type: String, default: null },
  },
  { _id: false },
);

const statusHistorySchema = new Schema<OrderStatusHistoryDoc>(
  {
    status: { type: String, enum: Object.values(ORDER_STATUSES), required: true },
    note: { type: String, default: null },
    actorRole: { type: String, default: null },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false },
);

const deliverySchema = new Schema<DeliveryDetailsDoc>(
  {
    address: { type: String, required: true },
    region: { type: String, default: null },
    city: { type: String, default: null },
    area: { type: String, default: null },
    landmark: { type: String, default: null },
    instructions: { type: String, default: null },
    mapLocation: {
      type: new Schema(
        {
          lat: { type: Number, required: true, min: -90, max: 90 },
          lng: { type: Number, required: true, min: -180, max: 180 },
          accuracy: { type: Number, default: null, min: 0 },
          source: { type: String, enum: ["GPS", "MAP"], default: null },
          capturedAt: { type: Date, default: null },
          label: { type: String, default: null, trim: true, maxlength: 300 },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { _id: false },
);

const pickupSchema = new Schema<PickupDetailsDoc>(
  {
    location: { type: String, required: true },
    pickupTime: { type: String, default: null },
  },
  { _id: false },
);

const paymentRefundSchema = new Schema<PaymentRefundDoc>({
  refundId: { type: String, default: null },
  amountPesewas: { type: Number, required: true, min: 0 },
  reason: { type: String, default: null },
  status: { type: String, required: true },
  gatewayResponse: { type: Schema.Types.Mixed, default: null },
  createdAt: { type: Date, default: () => new Date() },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
}, { _id: false });

const promotionSchema = new Schema<OrderPromotionDoc>(
  {
    promotionId: { type: Schema.Types.ObjectId, ref: "Promotion", required: true },
    name: { type: String, required: true },
    code: { type: String, default: null },
    discountType: { type: String, enum: ["PERCENTAGE", "FIXED_AMOUNT", "FREE_DELIVERY"], required: true },
    discountValue: { type: Number, required: true, min: 0 },
    discountPesewas: { type: Number, required: true, min: 0 },
    deliveryDiscountPesewas: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const paymentAttemptSchema = new Schema<PaymentAttemptDoc>(
  {
    provider: { type: String, enum: ["PAYSTACK"], required: true, default: "PAYSTACK" },
    method: { type: String, default: null },
    channel: { type: String, default: null },
    reference: { type: String, required: true },
    status: { type: String, enum: Object.values(PAYMENT_STATUSES), required: true, default: PAYMENT_STATUSES.PENDING },
    amountPesewas: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: ["GHS"], required: true, default: "GHS" },
    initializedAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    paystackTransactionId: { type: String, default: null },
    authorizationUrl: { type: String, default: null },
    accessCode: { type: String, default: null },
    failureReason: { type: String, default: null },
  },
  { _id: false, timestamps: true },
);

const paymentSchema = new Schema<PaymentDoc>(
  {
    provider: { type: String, enum: ["PAYSTACK"], required: true, default: "PAYSTACK" },
    method: { type: String, default: null },
    channel: { type: String, default: null },
    reference: { type: String, required: true },
    status: { type: String, enum: Object.values(PAYMENT_STATUSES), required: true, default: PAYMENT_STATUSES.PENDING },
    amountPesewas: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: ["GHS"], required: true, default: "GHS" },
    paidAt: { type: Date, default: null },
    paystackTransactionId: { type: String, default: null },
    authorizationUrl: { type: String, default: null },
    accessCode: { type: String, default: null },
    lastVerifiedAt: { type: Date, default: null },
    refunds: { type: [paymentRefundSchema], default: [] },
    attempts: { type: [paymentAttemptSchema], default: [] },
  },
  { _id: false },
);

const orderSchema = new Schema<OrderDoc>(
  {
    reference: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    customer: {
      fullName: { type: String, required: true },
      phone: { type: String, required: true },
      email: { type: String, default: null },
    },
    fulfilmentType: { type: String, enum: Object.values(FULFILMENT_TYPES), required: true },
    delivery: { type: deliverySchema, default: null },
    pickup: { type: pickupSchema, default: null },
    items: { type: [itemSchema], required: true },
    subtotalPesewas: { type: Number, required: true, min: 0 },
    discountTotalPesewas: { type: Number, required: true, min: 0 },
    deliveryFeePesewas: { type: Number, required: true, min: 0 },
    totalPesewas: { type: Number, required: true, min: 0 },
    currency: { type: String, enum: ["GHS"], required: true, default: "GHS" },
    promotion: { type: promotionSchema, default: null },
    payment: { type: paymentSchema, required: true },
    orderStatus: { type: String, enum: Object.values(ORDER_STATUSES), required: true, index: true },
    statusHistory: { type: [statusHistorySchema], default: [] },
    internalNotes: { type: String, default: null },
    internalNotesUpdatedAt: { type: Date, default: null },
    internalNotesUpdatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    internalNotesUpdatedByName: { type: String, default: null },
  },
  { timestamps: true },
);

orderSchema.index({ "payment.reference": 1 }, { unique: true });
orderSchema.index({ "payment.attempts.reference": 1 });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ "customer.phone": 1 });

export const OrderModel: Model<OrderDoc> =
  (mongoose.models.Order as Model<OrderDoc>) || mongoose.model<OrderDoc>("Order", orderSchema);
