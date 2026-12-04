import { Router } from "express";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import * as controller from "./finance.controller.js";

export const adminFinanceRouter = Router();

adminFinanceRouter.get("/overview", requirePermission(PERMISSIONS.ADMIN_FINANCIAL_READ), controller.overview);
adminFinanceRouter.get("/analytics", requirePermission(PERMISSIONS.ADMIN_FINANCIAL_READ), controller.analytics);
adminFinanceRouter.get("/transactions", requirePermission(PERMISSIONS.ADMIN_FINANCIAL_READ), controller.transactions);
adminFinanceRouter.get("/transactions/:reference", requirePermission(PERMISSIONS.ADMIN_FINANCIAL_READ), controller.transactionDetail);
adminFinanceRouter.get("/export", requirePermission(PERMISSIONS.ADMIN_FINANCIAL_EXPORT), controller.exportReport);
