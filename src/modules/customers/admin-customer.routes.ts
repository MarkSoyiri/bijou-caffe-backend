import { Router } from "express";
import { PERMISSIONS, ACCOUNT_STATUSES } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest, notFound } from "../../utils/errors.js";
import { UserModel } from "../users/user.model.js";
import { OrderModel } from "../orders/order.model.js";
import { ReservationModel } from "../reservations/reservation.model.js";
import { recordAudit } from "../audit/audit.service.js";

export const adminCustomerRouter = Router();

adminCustomerRouter.get("/", requirePermission(PERMISSIONS.ADMIN_CUSTOMERS_READ), asyncHandler(async (req, res) => {
  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const filter: any = { role: "CUSTOMER" };
  if (search) {
    filter.$or = [
      { fullName: { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } },
      { phone: { $regex: search, $options: "i" } },
    ];
  }
  const [users, total] = await Promise.all([
    UserModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    UserModel.countDocuments(filter),
  ]);
  const ids = users.map(u => u._id);
  const orderCounts = await OrderModel.aggregate([
    { $match: { userId: { $in: ids } } },
    { $group: { _id: "$userId", totalOrders: { $sum: 1 } } },
  ]);
  const countMap = new Map(orderCounts.map((o: any) => [String(o._id), o.totalOrders]));
  return ok(res, {
    customers: users.map((u: any) => ({
      id: String(u._id),
      fullName: u.fullName,
      email: u.email,
      phone: u.phone ?? null,
      role: u.role,
      accountStatus: u.accountStatus,
      totalOrders: countMap.get(String(u._id)) ?? 0,
      createdAt: u.createdAt,
    })),
    total, page, limit,
  });
}));adminCustomerRouter.get("/:id", requirePermission(PERMISSIONS.ADMIN_CUSTOMERS_READ), asyncHandler(async (req, res) => {
  const id = String(req.params.id || "");
  const user = await UserModel.findOne({ _id: id, role: "CUSTOMER" }).lean();
  if (!user) throw notFound("Customer not found");
  const [orders, reservations, spendAgg] = await Promise.all([
    OrderModel.find({ userId: user._id }).sort({ createdAt: -1 }).limit(20).lean(),
    ReservationModel.find({ $or: [{ userId: user._id }, { email: user.email }] }).sort({ createdAt: -1 }).limit(20).lean(),
    OrderModel.aggregate([{ $match: { userId: user._id, "payment.status": "SUCCESS" } }, { $group: { _id: null, total: { $sum: "$totalPesewas" }, count: { $sum: 1 } } }]),
  ]);
  return ok(res, {
    customer: { id: String(user._id), fullName: user.fullName, email: user.email, phone: user.phone ?? null, accountStatus: user.accountStatus, createdAt: user.createdAt },
    stats: { totalVerifiedSpendPesewas: spendAgg[0]?.total ?? 0, successfulOrders: spendAgg[0]?.count ?? 0 },
    orders: orders.map((o: any) => ({ reference: o.reference, orderStatus: o.orderStatus, paymentStatus: o.payment?.status, totalPesewas: o.totalPesewas, createdAt: o.createdAt })),
    reservations: reservations.map((r: any) => ({ id: String(r._id), date: r.date, time: r.time, partySize: r.partySize, status: r.status })),
  });
}));

adminCustomerRouter.patch("/:id/status", requirePermission(PERMISSIONS.ADMIN_CUSTOMERS_MANAGE), asyncHandler(async (req, res) => {
  const id = String(req.params.id || "");
  const accountStatus = String(req.body?.accountStatus || "");
  if (!Object.values(ACCOUNT_STATUSES).includes(accountStatus as any)) throw badRequest("Invalid account status");
  const user = await UserModel.findOne({ _id: id, role: "CUSTOMER" });
  if (!user) throw notFound("Customer not found");
  const before = user.accountStatus;
  user.accountStatus = accountStatus as any;
  await user.save();
  await recordAudit({ actor: req.authUser as any, action: "CUSTOMER_STATUS_UPDATE", resourceType: "User", resourceId: id, before: { accountStatus: before }, after: { accountStatus } });
  return ok(res, { customer: { id: String(user._id), accountStatus: user.accountStatus } });
}));
