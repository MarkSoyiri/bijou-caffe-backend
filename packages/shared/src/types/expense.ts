import type { ExpenseCategory, ExpensePaymentStatus } from "../schemas/expense.js";

export interface Expense {
  id: string;
  category: ExpenseCategory;
  description: string;
  amountPesewas: number;
  expenseDate: string;
  receiptUrl: string | null;
  paymentStatus: ExpensePaymentStatus;
  vendor: string | null;
  notes: string | null;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}
