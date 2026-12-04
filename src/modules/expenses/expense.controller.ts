import type { Request, Response } from "express";
import { expenseSchema } from "@bijou/shared";
import { asyncHandler } from "../../utils/async-handler.js";
import { badRequest } from "../../utils/errors.js";
import { ok } from "../../utils/response.js";
import { recordAudit } from "../audit/audit.service.js";
import * as svc from "./expense.service.js";

export const listExpenses = asyncHandler(async (req: Request, res: Response) => {
  const q = req.query as any;
  const data = await svc.listExpenses({ ...q, page: q.page ? Number(q.page) : 1, limit: q.limit ? Number(q.limit) : 20, includeArchived: q.includeArchived === "true" });
  return ok(res, data);
});

export const getExpense = asyncHandler(async (req: Request, res: Response) => ok(res, await svc.getExpense(String(req.params.id))));

export const createExpense = asyncHandler(async (req: Request, res: Response) => {
  const parsed = expenseSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid expense payload", parsed.error.issues);
  const data = await svc.createExpense(parsed.data, req.authUser?.id);
  await recordAudit({ actor: req.authUser as any, action: "EXPENSE_CREATED", resourceType: "EXPENSE", resourceId: data.expense.id, after: data.expense as any });
  return ok(res, data, 201);
});

export const updateExpense = asyncHandler(async (req: Request, res: Response) => {
  const before = await svc.getExpense(String(req.params.id));
  const data = await svc.updateExpense(String(req.params.id), req.body ?? {}, req.authUser?.id);
  await recordAudit({ actor: req.authUser as any, action: "EXPENSE_UPDATED", resourceType: "EXPENSE", resourceId: data.expense.id, before: before.expense as any, after: data.expense as any });
  return ok(res, data);
});

export const archiveExpense = asyncHandler(async (req: Request, res: Response) => {
  const before = await svc.getExpense(String(req.params.id));
  const data = await svc.archiveExpense(String(req.params.id), req.authUser?.id);
  await recordAudit({ actor: req.authUser as any, action: "EXPENSE_ARCHIVED", resourceType: "EXPENSE", resourceId: data.expense.id, before: before.expense as any, after: data.expense as any });
  return ok(res, data);
});
