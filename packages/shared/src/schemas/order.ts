import { z } from "zod";
import { FULFILMENT_TYPES, ORDER_STATUSES } from "../constants/statuses.js";

export const checkoutItemSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().min(1).max(50),
  selectedOptionIds: z.array(z.string().min(1)).default([]),
  specialInstructions: z.string().trim().max(500).optional().default(""),
});

export const deliveryDetailsSchema = z.object({
  address: z.string().trim().min(5).max(300),
  region: z.string().trim().max(120).optional().default(""),
  city: z.string().trim().max(120).optional().default(""),
  area: z.string().trim().max(120).optional().default(""),
  landmark: z.string().trim().max(200).optional().default(""),
  instructions: z.string().trim().max(500).optional().default(""),
  mapLocation: z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    })
    .nullable()
    .optional()
    .default(null),
});

export const pickupDetailsSchema = z.object({
  pickupTime: z.string().trim().max(120).optional().default(""),
});

export const createCheckoutSchema = z.object({
  customer: z.object({
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(7).max(30),
    email: z.string().trim().email().max(255).optional().or(z.literal("")).default(""),
  }),
  fulfilmentType: z.enum([FULFILMENT_TYPES.DELIVERY, FULFILMENT_TYPES.PICKUP]),
  delivery: deliveryDetailsSchema.optional(),
  pickup: pickupDetailsSchema.optional(),
  items: z.array(checkoutItemSchema).min(1).max(100),
  paymentChannels: z.array(z.enum(["card", "mobile_money", "bank_transfer", "ussd", "qr"])).optional(),
  promoCode: z.string().trim().max(40).optional().default(""),
}).superRefine((value, ctx) => {
  if (value.fulfilmentType === FULFILMENT_TYPES.DELIVERY && !value.delivery?.address) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["delivery", "address"],
      message: "Delivery address is required",
    });
  }
});

export const verifyPaymentQuerySchema = z.object({
  reference: z.string().trim().min(1),
});

export const retryPaymentSchema = z.object({
  phone: z.string().trim().min(7).max(30).optional(),
});

export const adminOrderQuerySchema = z.object({
  status: z.string().optional(),
  paymentStatus: z.string().optional(),
  fulfilmentType: z.enum([FULFILMENT_TYPES.DELIVERY, FULFILMENT_TYPES.PICKUP]).optional(),
  riderId: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  search: z.string().optional(),
  sort: z.enum(["newest", "oldest", "value_desc", "value_asc"]).optional().default("newest"),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(Object.values(ORDER_STATUSES) as [string, ...string[]]),
  note: z.string().trim().max(500).optional().default(""),
});

export const guestOrderLookupSchema = z.object({
  reference: z.string().trim().min(1),
  phone: z.string().trim().min(7).max(30).optional(),
  email: z.string().trim().email().optional(),
});

export type CreateCheckoutInput = z.infer<typeof createCheckoutSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type AdminOrderQuery = z.infer<typeof adminOrderQuerySchema>;
export type GuestOrderLookupInput = z.infer<typeof guestOrderLookupSchema>;
export type RetryPaymentInput = z.infer<typeof retryPaymentSchema>;
