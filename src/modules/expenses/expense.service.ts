import mongoose from "mongoose";
import { expenseSchema, type Expense, type ExpenseInput } from "@bijou/shared";
import { badRequest, notFound } from "../../utils/errors.js";
import { ExpenseModel, type ExpenseDocument } from "./expense.model.js";

function mapExpense(doc: ExpenseDocument): Expense {
  return {
    id: doc._id.toString(),
    category: doc.category,
    description: doc.description,
    amountPesewas: doc.amountPesewas,
    expenseDate: doc.expenseDate.toISOString(),
    receiptUrl: doc.receiptUrl ?? null,
    paymentStatus: doc.paymentStatus,
    vendor: doc.vendor ?? null,
    notes: doc.notes ?? null,
    isArchived: !!doc.isArchived,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function listExpenses(query: { page?: number; limit?: number; category?: string; from?: string; to?: string; search?: string; includeArchived?: boolean }) {
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const skip = (page - 1) * limit;
  const filter: any = {};
  if (!query.includeArchived) filter.isArchived = false;
  if (query.category) filter.category = query.category;
  if (query.from || query.to) {
    filter.expenseDate = {};
    if (query.from) filter.expenseDate.$gte = new Date(query.from);
    if (query.to) filter.expenseDate.$lte = new Date(query.to);
  }
  if (query.search) {
    const q = String(query.search).trim();
    filter.$or = [{ description: { $regex: q, $options: "i" } }, { vendor: { $regex: q, $options: "i" } }, { notes: { $regex: q, $options: "i" } }];
  }
  const [docs, total, totalAgg] = await Promise.all([
    ExpenseModel.find(filter).sort({ expenseDate: -1, createdAt: -1 }).skip(skip).limit(limit),
    ExpenseModel.countDocuments(filter),
    ExpenseModel.aggregate([{ $match: filter }, { $group: { _id: null, totalPesewas: { $sum: "$amountPesewas" } } }]),
  ]);
  return { expenses: docs.map(mapExpense), total, page, limit, totalPesewas: totalAgg[0]?.totalPesewas ?? 0 };
}

export async function getExpense(id: string) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Expense not found");
  const doc = await ExpenseModel.findById(id);
  if (!doc) throw notFound("Expense not found");
  return { expense: mapExpense(doc) };
}

export async function createExpense(input: ExpenseInput, actorId?: string | null) {
  const parsed = expenseSchema.safeParse(input);
  if (!parsed.success) throw badRequest("Invalid expense payload", parsed.error.issues);
  const doc = await ExpenseModel.create({
    ...parsed.data,
    expenseDate: new Date(parsed.data.expenseDate),
    receiptUrl: parsed.data.receiptUrl ?? null,
    vendor: parsed.data.vendor ?? null,
    notes: parsed.data.notes ?? null,
    createdBy: actorId || null,
    updatedBy: actorId || null,
  });
  return { expense: mapExpense(doc) };
}

export async function updateExpense(id: string, input: Partial<ExpenseInput>, actorId?: string | null) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Expense not found");
  const doc = await ExpenseModel.findById(id);
  if (!doc) throw notFound("Expense not found");
  const merged = {
    category: input.category ?? doc.category,
    description: input.description ?? doc.description,
    amountPesewas: input.amountPesewas ?? doc.amountPesewas,
    expenseDate: input.expenseDate ?? doc.expenseDate.toISOString(),
    receiptUrl: input.receiptUrl !== undefined ? input.receiptUrl : doc.receiptUrl,
    paymentStatus: input.paymentStatus ?? doc.paymentStatus,
    vendor: input.vendor !== undefined ? input.vendor : doc.vendor,
    notes: input.notes !== undefined ? input.notes : doc.notes,
  };
  const parsed = expenseSchema.safeParse(merged);
  if (!parsed.success) throw badRequest("Invalid expense payload", parsed.error.issues);
  Object.assign(doc, {
    ...parsed.data,
    expenseDate: new Date(parsed.data.expenseDate),
    receiptUrl: parsed.data.receiptUrl ?? null,
    vendor: parsed.data.vendor ?? null,
    notes: parsed.data.notes ?? null,
    updatedBy: actorId || null,
  });
  await doc.save();
  return { expense: mapExpense(doc) };
}

export async function archiveExpense(id: string, actorId?: string | null) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Expense not found");
  const doc = await ExpenseModel.findById(id);
  if (!doc) throw notFound("Expense not found");
  doc.isArchived = true;
  doc.updatedBy = actorId ? new mongoose.Types.ObjectId(actorId) as any : doc.updatedBy;
  await doc.save();
  return { expense: mapExpense(doc) };
}
