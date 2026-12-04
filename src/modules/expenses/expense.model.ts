import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import { EXPENSE_CATEGORIES, EXPENSE_PAYMENT_STATUSES, type ExpenseCategory, type ExpensePaymentStatus } from "@bijou/shared";

export interface ExpenseDoc {
  category: ExpenseCategory;
  description: string;
  amountPesewas: number;
  expenseDate: Date;
  receiptUrl: string | null;
  paymentStatus: ExpensePaymentStatus;
  vendor: string | null;
  notes: string | null;
  isArchived: boolean;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ExpenseDocument = HydratedDocument<ExpenseDoc>;

const expenseSchema = new Schema<ExpenseDoc>(
  {
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true, index: true },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    amountPesewas: { type: Number, required: true, min: 1 },
    expenseDate: { type: Date, required: true, index: true },
    receiptUrl: { type: String, default: null },
    paymentStatus: { type: String, enum: EXPENSE_PAYMENT_STATUSES, default: "UNPAID", index: true },
    vendor: { type: String, default: null },
    notes: { type: String, default: null },
    isArchived: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
  },
  { timestamps: true },
);

expenseSchema.index({ expenseDate: -1, createdAt: -1 });

export const ExpenseModel: Model<ExpenseDoc> =
  (mongoose.models.Expense as Model<ExpenseDoc>) || mongoose.model<ExpenseDoc>("Expense", expenseSchema);
