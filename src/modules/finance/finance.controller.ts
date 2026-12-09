import type { Request, Response } from "express";
import * as XLSX from "xlsx";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { notFound, badRequest } from "../../utils/errors.js";
import * as svc from "./finance.service.js";

const rangeKeys = ["today","yesterday","last7","last30","thisMonth","lastMonth","custom"] as const;
function parseRange(q: any) {
  const range = rangeKeys.includes(q.range) ? q.range : "last30";
  return { range, from: q.from ? String(q.from) : undefined, to: q.to ? String(q.to) : undefined };
}

export const overview = asyncHandler(async (req: Request, res: Response) => {
  const { range, from, to } = parseRange(req.query);
  return ok(res, await svc.getFinanceOverview(range, from, to));
});

export const analytics = asyncHandler(async (req: Request, res: Response) => {
  const { range, from, to } = parseRange(req.query);
  const granularity = ["day","week","month"].includes(String(req.query.granularity)) ? String(req.query.granularity) as "day"|"week"|"month" : "day";
  return ok(res, await svc.getFinanceAnalytics(range, from, to, granularity));
});

export const transactions = asyncHandler(async (req: Request, res: Response) => {
  const q = req.query as any;
  return ok(res, await svc.listFinanceTransactions({ page: q.page ? Number(q.page) : 1, limit: q.limit ? Number(q.limit) : 20, status: q.status, paymentMethod: q.paymentMethod, search: q.search, from: q.from, to: q.to }));
});

export const transactionDetail = asyncHandler(async (req: Request, res: Response) => {
  const data = await svc.getFinanceTransaction(String(req.params.reference));
  if (!data) throw notFound("Transaction not found");
  return ok(res, { transaction: data });
});

export const exportReport = asyncHandler(async (req: Request, res: Response) => {
  const { range, from, to } = parseRange(req.query);
  const type = String(req.query.type || "revenue");
  const format = String(req.query.format || "csv").toLowerCase();
  const allowed = ["revenue","orders","payments","refunds","expenses","profit-loss","product-performance"];
  if (!allowed.includes(type)) throw badRequest("Invalid report type");
  const report = await svc.buildFinanceReport(type, range, from, to);
  if (format === "xlsx") {
    const rows = Array.isArray(report.rows) ? report.rows : [];
    const worksheet = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ note: "No data for selected period/filters" }]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Report");
    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
    const filename = report.filename.replace(/\.csv$/i, ".xlsx");
    res.status(200);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
    return;
  }

  res.status(200);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${report.filename}"`);
  res.send("\uFEFF" + report.csv);
  return;
});
