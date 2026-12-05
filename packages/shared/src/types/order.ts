import type { FulfilmentType, OrderStatus, PaymentStatus } from "../constants/statuses.js";

export interface OrderItemCustomization {
  groupId: string;
  groupName: string;
  optionId: string;
  optionLabel: string;
  priceDeltaPesewas: number;
}

export interface OrderItem {
  productId: string;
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
  selections: OrderItemCustomization[];
  specialInstructions: string | null;
  appliedEventSlug: string | null;
}

export interface OrderStatusHistoryEntry {
  status: OrderStatus;
  note: string | null;
  actorRole: string | null;
  actorId: string | null;
  createdAt: string;
}

export interface DeliveryDetails {
  address: string;
  region: string | null;
  city: string | null;
  area: string | null;
  landmark: string | null;
  instructions: string | null;
  mapLocation: { lat: number; lng: number } | null;
}

export interface PickupDetails {
  location: string;
  pickupTime: string | null;
}

export interface PaymentRefund {
  refundId: string | null;
  amountPesewas: number;
  reason: string | null;
  status: string;
  createdAt: string;
  createdBy: string | null;
}

export interface PaymentAttempt {
  provider: "PAYSTACK";
  method: string | null;
  channel: string | null;
  reference: string;
  status: PaymentStatus;
  amountPesewas: number;
  currency: "GHS";
  createdAt: string;
  initializedAt: string | null;
  verifiedAt: string | null;
  paidAt: string | null;
  paystackTransactionId: string | null;
  authorizationUrl: string | null;
  failureReason: string | null;
}

export interface PaymentDetails {
  provider: "PAYSTACK";
  method: string | null;
  channel: string | null;
  reference: string;
  status: PaymentStatus;
  amountPesewas: number;
  currency: "GHS";
  paidAt: string | null;
  paystackTransactionId: string | null;
  authorizationUrl: string | null;
  refunds?: PaymentRefund[];
  attempts?: PaymentAttempt[];
}

export interface OrderPromotionSnapshot {
  promotionId: string;
  name: string;
  code: string | null;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_DELIVERY";
  discountValue: number;
  discountPesewas: number;
  deliveryDiscountPesewas: number;
}

export interface OrderDeliverySummary {
  status: string | null;
  riderId: string | null;
  riderUserId: string | null;
  riderName: string | null;
  riderPhone: string | null;
  assignedAt: string | null;
  deliveredAt: string | null;
  failureReason: string | null;
}

export interface Order {
  id: string;
  reference: string;
  userId: string | null;
  customer: {
    fullName: string;
    phone: string;
    email: string | null;
  };
  fulfilmentType: FulfilmentType;
  delivery: DeliveryDetails | null;
  pickup: PickupDetails | null;
  items: OrderItem[];
  subtotalPesewas: number;
  discountTotalPesewas: number;
  deliveryFeePesewas: number;
  totalPesewas: number;
  currency: "GHS";
  promotion: OrderPromotionSnapshot | null;
  payment: PaymentDetails;
  orderStatus: OrderStatus;
  statusHistory: OrderStatusHistoryEntry[];
  internalNotes?: string | null;
  internalNotesUpdatedAt?: string | null;
  internalNotesUpdatedBy?: string | null;
  internalNotesUpdatedByName?: string | null;
  deliveryInfo?: OrderDeliverySummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrackingRiderInfo {
  fullName: string;
  profilePhoto: string | null;
  phone: string | null;
  currentLocation: { lat: number; lng: number; updatedAt: string } | null;
}

export interface TrackingDeliveryInfo {
  status: string;
  assignedAt: string | null;
  acceptedAt: string | null;
  arrivedAt: string | null;
  collectedAt: string | null;
  outForDeliveryAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
  estimatedArrivalAt: string | null;
}

export interface PublicOrderTracking {
  reference: string;
  customerFirstName: string;
  fulfilmentType: FulfilmentType;
  delivery: Pick<DeliveryDetails, "address" | "area" | "city" | "region" | "landmark"> | null;
  pickup: PickupDetails | null;
  items: Array<{
    name: string;
    quantity: number;
    lineTotalPesewas: number;
    selections: Array<{ groupName: string; optionLabel: string }>;
  }>;
  subtotalPesewas: number;
  discountTotalPesewas: number;
  deliveryFeePesewas: number;
  totalPesewas: number;
  currency: "GHS";
  payment: {
    status: PaymentStatus;
    method: string | null;
    channel: string | null;
    reference: string;
    paidAt: string | null;
  };
  orderStatus: OrderStatus;
  statusHistory: OrderStatusHistoryEntry[];
  createdAt: string;
  updatedAt: string;
  rider?: TrackingRiderInfo | null;
  deliveryTracking?: TrackingDeliveryInfo | null;
}

export interface CheckoutInitResponse {
  order: Order;
  authorizationUrl: string | null;
  accessCode: string | null;
}

export interface PaystackVerifyResponse {
  order: Order;
  verified: boolean;
}
