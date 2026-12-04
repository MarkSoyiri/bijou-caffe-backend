import { Router } from "express";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import * as controller from "./expense.controller.js";

export const adminExpenseRouter = Router();

adminExpenseRouter.get("/", requirePermission(PERMISSIONS.ADMIN_EXPENSES_READ), controller.listExpenses);
adminExpenseRouter.post("/", requirePermission(PERMISSIONS.ADMIN_EXPENSES_MANAGE), controller.createExpense);
adminExpenseRouter.get("/:id", requirePermission(PERMISSIONS.ADMIN_EXPENSES_READ), controller.getExpense);
adminExpenseRouter.patch("/:id", requirePermission(PERMISSIONS.ADMIN_EXPENSES_MANAGE), controller.updateExpense);
adminExpenseRouter.post("/:id/archive", requirePermission(PERMISSIONS.ADMIN_EXPENSES_MANAGE), controller.archiveExpense);
