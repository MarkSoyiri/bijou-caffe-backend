import { z } from "zod";

export const EXPENSE_CATEGORIES = [
  "INGREDIENTS_FOOD_SUPPLIES",
  "PACKAGING",
  "STAFF_EXPENSES",
  "UTILITIES",
  "DELIVERY_TRANSPORTATION",
  "EQUIPMENT_MAINTENANCE",
  "MARKETING",
  "RENT",
  "OTHER",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_PAYMENT_STATUSES = ["UNPAID", "PAID"] as const;
export type ExpensePaymentStatus = (typeof EXPENSE_PAYMENT_STATUSES)[number];

export const expenseSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES),
  description: z.string().trim().min(2).max(500),
  amountPesewas: z.number().int().positive(),
  expenseDate: z.string().datetime(),
  receiptUrl: z.string().trim().max(500).nullable().optional(),
  paymentStatus: z.enum(EXPENSE_PAYMENT_STATUSES).default("UNPAID"),
  vendor: z.string().trim().max(160).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export type ExpenseInput = z.infer<typeof expenseSchema>;
