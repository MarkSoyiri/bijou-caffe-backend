import { PAYMENT_STATUSES } from "@bijou/shared";
import { OrderModel } from "../orders/order.model.js";
import { ExpenseModel } from "../expenses/expense.model.js";

type RangeKey = "today" | "yesterday" | "last7" | "last30" | "thisMonth" | "lastMonth" | "custom";

function startOfDay(d: Date) { const x = new Date(d); x.setHours(0,0,0,0); return x; }
function endOfDay(d: Date) { const x = new Date(d); x.setHours(23,59,59,999); return x; }
function startOfMonth(d: Date) { return new Date(d.getFullYear(), d.getMonth(), 1, 0,0,0,0); }
function endOfMonth(d: Date) { return new Date(d.getFullYear(), d.getMonth()+1, 0, 23,59,59,999); }
function addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate()+n); return x; }

export function resolveRange(range: RangeKey, from?: string, to?: string) {
  const now = new Date();
  let start: Date; let end: Date; let prevStart: Date; let prevEnd: Date;
  if (range === "today") { start = startOfDay(now); end = endOfDay(now); prevStart = addDays(start,-1); prevEnd = addDays(end,-1); }
  else if (range === "yesterday") { end = endOfDay(addDays(now,-1)); start = startOfDay(addDays(now,-1)); prevStart = addDays(start,-1); prevEnd = addDays(end,-1); }
  else if (range === "last7") { end = endOfDay(now); start = startOfDay(addDays(now,-6)); prevEnd = endOfDay(addDays(start,-1)); prevStart = startOfDay(addDays(prevEnd,-6)); }
  else if (range === "last30") { end = endOfDay(now); start = startOfDay(addDays(now,-29)); prevEnd = endOfDay(addDays(start,-1)); prevStart = startOfDay(addDays(prevEnd,-29)); }
  else if (range === "thisMonth") { start = startOfMonth(now); end = endOfDay(now); const prev = new Date(now.getFullYear(), now.getMonth()-1, 1); prevStart = startOfMonth(prev); prevEnd = endOfMonth(prev); }
  else if (range === "lastMonth") { const prev = new Date(now.getFullYear(), now.getMonth()-1, 1); start = startOfMonth(prev); end = endOfMonth(prev); const prev2 = new Date(prev.getFullYear(), prev.getMonth()-1, 1); prevStart = startOfMonth(prev2); prevEnd = endOfMonth(prev2); }
  else { start = from ? startOfDay(new Date(from)) : startOfDay(addDays(now,-29)); end = to ? endOfDay(new Date(to)) : endOfDay(now); const ms = Math.max(86400000, end.getTime()-start.getTime()+1); prevEnd = new Date(start.getTime()-1); prevStart = new Date(prevEnd.getTime()-ms+1); }
  return { start, end, prevStart, prevEnd };
}

function pctChange(current: number, previous: number) {
  if (previous === 0) return current === 0 ? 0 : 100;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

function refundSumExpr() {
  return {
    $sum: {
      $map: {
        input: {
          $filter: {
            input: { $ifNull: ["$payment.refunds", []] },
            as: "r",
            cond: { $in: [{ $toLower: { $ifNull: ["$$r.status", ""] } }, ["success", "processed"]] },
          },
        },
        as: "r",
        in: { $ifNull: ["$$r.amountPesewas", 0] },
      },
    },
  };
}

const paidMatch = (start: Date, end: Date) => ({ "payment.status": PAYMENT_STATUSES.SUCCESS, "payment.paidAt": { $gte: start, $lte: end } });

async function paidOrderMetrics(start: Date, end: Date) {
  const [agg] = await OrderModel.aggregate([
    { $match: paidMatch(start, end) },
    { $group: { _id: null, totalOrders: { $sum: 1 }, grossSalesPesewas: { $sum: "$subtotalPesewas" }, totalRevenuePesewas: { $sum: "$totalPesewas" }, discountsGrantedPesewas: { $sum: "$discountTotalPesewas" }, deliveryFeesCollectedPesewas: { $sum: "$deliveryFeePesewas" }, refundTotalsPesewas: { $sum: refundSumExpr() } } },
  ]);
  const m = agg || { totalOrders: 0, grossSalesPesewas: 0, totalRevenuePesewas: 0, discountsGrantedPesewas: 0, deliveryFeesCollectedPesewas: 0, refundTotalsPesewas: 0 };
  const netRevenuePesewas = Math.max(0, m.totalRevenuePesewas - m.refundTotalsPesewas);
  return { ...m, netRevenuePesewas, averageOrderValuePesewas: m.totalOrders ? Math.round(m.totalRevenuePesewas / m.totalOrders) : 0 };
}

async function paymentStatusCounts(start: Date, end: Date) {
  const rows = await OrderModel.aggregate([
    { $match: { createdAt: { $gte: start, $lte: end } } },
    { $group: { _id: "$payment.status", count: { $sum: 1 } } },
  ]);
  const map = new Map(rows.map((r: any) => [r._id, r.count]));
  return {
    successfulPayments: map.get(PAYMENT_STATUSES.SUCCESS) ?? 0,
    pendingPayments: map.get(PAYMENT_STATUSES.PENDING) ?? 0,
    failedPayments: (map.get(PAYMENT_STATUSES.FAILED) ?? 0) + (map.get(PAYMENT_STATUSES.ABANDONED) ?? 0),
  };
}

async function expenseTotal(start: Date, end: Date) {
  const [agg] = await ExpenseModel.aggregate([
    { $match: { isArchived: false, expenseDate: { $gte: start, $lte: end } } },
    { $group: { _id: null, totalPesewas: { $sum: "$amountPesewas" } } },
  ]);
  return agg?.totalPesewas ?? 0;
}

export async function getFinanceOverview(range: RangeKey, from?: string, to?: string) {
  const { start, end, prevStart, prevEnd } = resolveRange(range, from, to);
  const [current, previous, payments, prevPayments, expenses, prevExpenses] = await Promise.all([
    paidOrderMetrics(start, end), paidOrderMetrics(prevStart, prevEnd), paymentStatusCounts(start, end), paymentStatusCounts(prevStart, prevEnd), expenseTotal(start, end), expenseTotal(prevStart, prevEnd),
  ]);
  const comparison = (key: string, cur: number, prev: number) => ({ key, current: cur, previous: prev, changePercent: pctChange(cur, prev) });
  return {
    range: { key: range, start: start.toISOString(), end: end.toISOString(), previousStart: prevStart.toISOString(), previousEnd: prevEnd.toISOString() },
    overview: {
      totalRevenuePesewas: current.totalRevenuePesewas,
      grossSalesPesewas: current.grossSalesPesewas,
      netRevenuePesewas: current.netRevenuePesewas,
      totalOrders: current.totalOrders,
      averageOrderValuePesewas: current.averageOrderValuePesewas,
      successfulPayments: payments.successfulPayments,
      pendingPayments: payments.pendingPayments,
      failedPayments: payments.failedPayments,
      refundTotalsPesewas: current.refundTotalsPesewas,
      discountsGrantedPesewas: current.discountsGrantedPesewas,
      deliveryFeesCollectedPesewas: current.deliveryFeesCollectedPesewas,
      recordedExpensesPesewas: expenses,
      netSalesPesewas: Math.max(0, current.grossSalesPesewas - current.discountsGrantedPesewas - current.refundTotalsPesewas),
      estimatedOperatingProfitPesewas: current.netRevenuePesewas - expenses,
    },
    comparison: [
      comparison("totalRevenuePesewas", current.totalRevenuePesewas, previous.totalRevenuePesewas),
      comparison("grossSalesPesewas", current.grossSalesPesewas, previous.grossSalesPesewas),
      comparison("netRevenuePesewas", current.netRevenuePesewas, previous.netRevenuePesewas),
      comparison("totalOrders", current.totalOrders, previous.totalOrders),
      comparison("averageOrderValuePesewas", current.averageOrderValuePesewas, previous.averageOrderValuePesewas),
      comparison("refundTotalsPesewas", current.refundTotalsPesewas, previous.refundTotalsPesewas),
      comparison("discountsGrantedPesewas", current.discountsGrantedPesewas, previous.discountsGrantedPesewas),
      comparison("deliveryFeesCollectedPesewas", current.deliveryFeesCollectedPesewas, previous.deliveryFeesCollectedPesewas),
      comparison("recordedExpensesPesewas", expenses, prevExpenses),
    ],
  };
}


export async function getFinanceAnalytics(range: RangeKey, from?: string, to?: string, granularity: "day" | "week" | "month" = "day") {
  const { start, end } = resolveRange(range, from, to);
  const dateFormat = granularity === "month" ? "%Y-%m" : granularity === "week" ? "%G-W%V" : "%Y-%m-%d";
  const dateExpr = { $dateToString: { format: dateFormat, date: "$payment.paidAt" } };
  const match = paidMatch(start, end);

  const [series, byPaymentMethod, byFulfilment, byCategory, byProduct, discountImpact] = await Promise.all([
    OrderModel.aggregate([
      { $match: match },
      { $group: { _id: dateExpr, revenuePesewas: { $sum: "$totalPesewas" }, orders: { $sum: 1 }, grossSalesPesewas: { $sum: "$subtotalPesewas" }, discountsPesewas: { $sum: "$discountTotalPesewas" }, refundsPesewas: { $sum: refundSumExpr() } } },
      { $sort: { _id: 1 } },
    ]),
    OrderModel.aggregate([
      { $match: match },
      { $group: { _id: { $ifNull: ["$payment.channel", "$payment.method"] }, revenuePesewas: { $sum: "$totalPesewas" }, orders: { $sum: 1 } } },
      { $sort: { revenuePesewas: -1 } },
    ]),
    OrderModel.aggregate([
      { $match: match },
      { $group: { _id: "$fulfilmentType", revenuePesewas: { $sum: "$totalPesewas" }, orders: { $sum: 1 } } },
      { $sort: { revenuePesewas: -1 } },
    ]),
    OrderModel.aggregate([
      { $match: match }, { $unwind: "$items" },
      { $lookup: { from: "products", localField: "items.productId", foreignField: "_id", as: "product" } },
      { $unwind: { path: "$product", preserveNullAndEmptyArrays: true } },
      { $lookup: { from: "categories", localField: "product.categoryId", foreignField: "_id", as: "category" } },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      { $group: { _id: { $ifNull: ["$category.name", "Uncategorized"] }, revenuePesewas: { $sum: "$items.finalLineTotalPesewas" }, quantity: { $sum: "$items.quantity" } } },
      { $sort: { revenuePesewas: -1 } }, { $limit: 20 },
    ]),
    OrderModel.aggregate([
      { $match: match }, { $unwind: "$items" },
      { $group: { _id: "$items.name", revenuePesewas: { $sum: "$items.finalLineTotalPesewas" }, quantity: { $sum: "$items.quantity" } } },
      { $sort: { revenuePesewas: -1 } }, { $limit: 20 },
    ]),
    OrderModel.aggregate([
      { $match: { ...match, discountTotalPesewas: { $gt: 0 } } },
      { $group: { _id: { $ifNull: ["$promotion.name", "Event/Other discount"] }, discountPesewas: { $sum: "$discountTotalPesewas" }, orders: { $sum: 1 }, revenuePesewas: { $sum: "$totalPesewas" } } },
      { $sort: { discountPesewas: -1 } }, { $limit: 20 },
    ]),
  ]);

  return {
    range: { start: start.toISOString(), end: end.toISOString(), granularity },
    series: series.map((r: any) => ({ period: r._id, revenuePesewas: r.revenuePesewas, orders: r.orders, grossSalesPesewas: r.grossSalesPesewas, discountsPesewas: r.discountsPesewas, refundsPesewas: r.refundsPesewas })),
    byPaymentMethod: byPaymentMethod.map((r: any) => ({ method: r._id || "Unknown", revenuePesewas: r.revenuePesewas, orders: r.orders })),
    byFulfilment: byFulfilment.map((r: any) => ({ fulfilmentType: r._id || "Unknown", revenuePesewas: r.revenuePesewas, orders: r.orders })),
    byCategory: byCategory.map((r: any) => ({ category: r._id, revenuePesewas: r.revenuePesewas, quantity: r.quantity })),
    byProduct: byProduct.map((r: any) => ({ product: r._id, revenuePesewas: r.revenuePesewas, quantity: r.quantity })),
    discountImpact: discountImpact.map((r: any) => ({ name: r._id, discountPesewas: r.discountPesewas, orders: r.orders, revenuePesewas: r.revenuePesewas })),
  };
}


export async function listFinanceTransactions(query: { page?: number; limit?: number; status?: string; paymentMethod?: string; search?: string; from?: string; to?: string }) {
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const skip = (page - 1) * limit;
  const filter: any = {};
  if (query.status) filter["payment.status"] = query.status;
  if (query.paymentMethod) filter.$or = [{ "payment.channel": query.paymentMethod }, { "payment.method": query.paymentMethod }];
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = startOfDay(new Date(query.from));
    if (query.to) filter.createdAt.$lte = endOfDay(new Date(query.to));
  }
  if (query.search) {
    const q = String(query.search).trim();
    const searchOr = [
      { reference: { $regex: q, $options: "i" } },
      { "payment.reference": { $regex: q, $options: "i" } },
      { "customer.fullName": { $regex: q, $options: "i" } },
      { "customer.email": { $regex: q, $options: "i" } },
      { "customer.phone": { $regex: q, $options: "i" } },
    ];
    filter.$and = [...(filter.$and || []), { $or: searchOr }];
  }
  const [docs, total] = await Promise.all([
    OrderModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    OrderModel.countDocuments(filter),
  ]);
  const transactions = docs.map((o: any) => ({
    transactionReference: o.payment?.reference || null,
    orderReference: o.reference,
    customer: o.customer?.fullName || null,
    amountPesewas: o.payment?.amountPesewas ?? o.totalPesewas,
    paymentMethod: o.payment?.channel || o.payment?.method || null,
    status: o.payment?.status || "UNKNOWN",
    paymentDate: o.payment?.paidAt ? new Date(o.payment.paidAt).toISOString() : null,
    refundStatus: (o.payment?.refunds || []).length ? (o.payment.refunds.some((r: any) => ["success","processed"].includes(String(r.status).toLowerCase())) ? "REFUNDED" : "REFUND_PENDING") : "NONE",
    refunds: (o.payment?.refunds || []).map((r: any) => ({ refundId: r.refundId, amountPesewas: r.amountPesewas, status: r.status, reason: r.reason, createdAt: r.createdAt })),
  }));
  return { transactions, total, page, limit };
}

export async function getFinanceTransaction(reference: string) {
  const o: any = await OrderModel.findOne({ $or: [{ reference }, { "payment.reference": reference }] }).lean();
  if (!o) return null;
  return {
    transactionReference: o.payment?.reference || null,
    orderReference: o.reference,
    customer: o.customer,
    amountPesewas: o.payment?.amountPesewas ?? o.totalPesewas,
    paymentMethod: o.payment?.channel || o.payment?.method || null,
    status: o.payment?.status || "UNKNOWN",
    paymentDate: o.payment?.paidAt ? new Date(o.payment.paidAt).toISOString() : null,
    createdAt: o.createdAt,
    orderTotalPesewas: o.totalPesewas,
    subtotalPesewas: o.subtotalPesewas,
    discountTotalPesewas: o.discountTotalPesewas,
    deliveryFeePesewas: o.deliveryFeePesewas,
    promotion: o.promotion ?? null,
    refunds: o.payment?.refunds ?? [],
  };
}

function csvEscape(v: any) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCsv(rows: Record<string, any>[]) {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  return [headers.join(","), ...rows.map((r) => headers.map((h) => csvEscape(r[h])).join(","))].join("\n");
}

export async function buildFinanceReport(type: string, range: RangeKey, from?: string, to?: string) {
  const { start, end } = resolveRange(range, from, to);
  if (type === "revenue") {
    const overview = await getFinanceOverview(range, from, to);
    return { filename: `revenue-report.csv`, csv: toCsv([overview.overview as any]), rows: [overview.overview] };
  }
  if (type === "orders") {
    const orders = await OrderModel.find({ createdAt: { $gte: start, $lte: end } }).sort({ createdAt: -1 }).lean();
    const rows = orders.map((o: any) => ({ reference: o.reference, createdAt: o.createdAt, status: o.orderStatus, paymentStatus: o.payment?.status, fulfilmentType: o.fulfilmentType, customer: o.customer?.fullName, subtotalPesewas: o.subtotalPesewas, discountTotalPesewas: o.discountTotalPesewas, deliveryFeePesewas: o.deliveryFeePesewas, totalPesewas: o.totalPesewas }));
    return { filename: "orders-report.csv", csv: toCsv(rows), rows };
  }
  if (type === "payments") {
    const orders = await OrderModel.find({ createdAt: { $gte: start, $lte: end } }).sort({ createdAt: -1 }).lean();
    const rows = orders.map((o: any) => ({ paymentReference: o.payment?.reference, orderReference: o.reference, customer: o.customer?.fullName, amountPesewas: o.payment?.amountPesewas ?? o.totalPesewas, status: o.payment?.status, method: o.payment?.channel || o.payment?.method, paidAt: o.payment?.paidAt }));
    return { filename: "payments-report.csv", csv: toCsv(rows), rows };
  }
  if (type === "refunds") {
    const orders = await OrderModel.find({ "payment.refunds.0": { $exists: true }, createdAt: { $gte: start, $lte: end } }).lean();
    const rows = orders.flatMap((o: any) => (o.payment?.refunds || []).map((r: any) => ({ orderReference: o.reference, paymentReference: o.payment?.reference, refundId: r.refundId, amountPesewas: r.amountPesewas, status: r.status, reason: r.reason, createdAt: r.createdAt })));
    return { filename: "refunds-report.csv", csv: toCsv(rows), rows };
  }
  if (type === "expenses") {
    const expenses = await ExpenseModel.find({ isArchived: false, expenseDate: { $gte: start, $lte: end } }).sort({ expenseDate: -1 }).lean();
    const rows = expenses.map((e: any) => ({ date: e.expenseDate, category: e.category, description: e.description, amountPesewas: e.amountPesewas, paymentStatus: e.paymentStatus, vendor: e.vendor, notes: e.notes }));
    return { filename: "expenses-report.csv", csv: toCsv(rows), rows };
  }
  if (type === "profit-loss") {
    const overview = await getFinanceOverview(range, from, to);
    const rows = [{
      grossSalesPesewas: overview.overview.grossSalesPesewas,
      discountsPesewas: overview.overview.discountsGrantedPesewas,
      refundsPesewas: overview.overview.refundTotalsPesewas,
      deliveryRevenuePesewas: overview.overview.deliveryFeesCollectedPesewas,
      recordedExpensesPesewas: overview.overview.recordedExpensesPesewas,
      netSalesPesewas: overview.overview.netSalesPesewas,
      totalRevenuePesewas: overview.overview.totalRevenuePesewas,
      netRevenuePesewas: overview.overview.netRevenuePesewas,
      estimatedOperatingProfitPesewas: overview.overview.estimatedOperatingProfitPesewas,
      note: "Estimated operating profit excludes unrecorded costs such as COGS unless recorded as expenses.",
    }];
    return { filename: "profit-loss-report.csv", csv: toCsv(rows), rows };
  }
  if (type === "product-performance") {
    const analytics = await getFinanceAnalytics(range, from, to, "day");
    const rows = analytics.byProduct.map((p: any) => ({ product: p.product, quantity: p.quantity, revenuePesewas: p.revenuePesewas }));
    return { filename: "product-performance-report.csv", csv: toCsv(rows), rows };
  }
  return { filename: "report.csv", csv: "", rows: [] };
}
