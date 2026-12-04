import { Router } from "express";
import { z } from "zod";
import { PERMISSIONS, ROLES, ACCOUNT_STATUSES } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest, conflict, forbidden, notFound } from "../../utils/errors.js";
import { UserModel } from "../users/user.model.js";
import { AdminUserModel } from "./admin-user.model.js";
import { hashPassword } from "../auth/auth.service.js";
import { recordAudit } from "../audit/audit.service.js";
import { EmployeeProfileModel, EMPLOYEE_DEPARTMENTS, EMPLOYMENT_TYPES, EMPLOYMENT_STATUSES } from "./employee-profile.model.js";
import { LeaveRequestModel, LEAVE_STATUSES } from "./leave-request.model.js";
import { AuditLogModel } from "../audit/audit.model.js";

export const adminStaffRouter = Router();

const createStaffSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().min(7).max(30).optional().nullable(),
  password: z.string().min(8).max(128),
  role: z.enum([ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF, ROLES.RIDER]),
  accountStatus: z.enum([ACCOUNT_STATUSES.ACTIVE, ACCOUNT_STATUSES.SUSPENDED, ACCOUNT_STATUSES.DISABLED]).optional(),
  employeeId: z.string().trim().min(2).max(40).optional(),
  department: z.enum(EMPLOYEE_DEPARTMENTS).optional(),
  jobTitle: z.string().trim().min(2).max(120).optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
  employmentStatus: z.enum(EMPLOYMENT_STATUSES).optional(),
  startDate: z.string().optional().nullable(),
  emergencyContactName: z.string().trim().max(120).optional().nullable(),
  emergencyContactPhone: z.string().trim().max(30).optional().nullable(),
  profilePhoto: z.string().trim().max(500).optional().nullable(),
  internalNotes: z.string().trim().max(2000).optional().nullable(),
});

function makeEmployeeId() { return `EMP-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2,5).toUpperCase()}`; }

async function buildStaffView(user: any) {
  const profile = await EmployeeProfileModel.findOne({ userId: user._id }).lean();
  return {
    id: String(user._id),
    fullName: user.fullName,
    email: user.email,
    phone: user.phone ?? null,
    role: user.role,
    accountStatus: user.accountStatus,
    createdAt: user.createdAt,
    employee: profile ? {
      id: String((profile as any)._id),
      employeeId: (profile as any).employeeId,
      department: (profile as any).department,
      jobTitle: (profile as any).jobTitle,
      employmentType: (profile as any).employmentType,
      employmentStatus: (profile as any).employmentStatus,
      startDate: (profile as any).startDate,
      emergencyContactName: (profile as any).emergencyContactName,
      emergencyContactPhone: (profile as any).emergencyContactPhone,
      profilePhoto: (profile as any).profilePhoto,
      internalNotes: (profile as any).internalNotes,
    } : null,
  };
}

adminStaffRouter.get("/stats", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (_req, res) => {
  const staffRoles = [ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF, ROLES.RIDER];
  const [total, active, inactive, byDept, pendingLeave, recent] = await Promise.all([
    UserModel.countDocuments({ role: { $in: staffRoles } }),
    UserModel.countDocuments({ role: { $in: staffRoles }, accountStatus: ACCOUNT_STATUSES.ACTIVE }),
    UserModel.countDocuments({ role: { $in: staffRoles }, accountStatus: { $ne: ACCOUNT_STATUSES.ACTIVE } }),
    EmployeeProfileModel.aggregate([{ $group: { _id: "$department", count: { $sum: 1 } } }]),
    LeaveRequestModel.countDocuments({ status: "PENDING" }),
    UserModel.find({ role: { $in: staffRoles } }).sort({ createdAt: -1 }).limit(5).lean(),
  ]);
  return ok(res, {
    stats: {
      totalEmployees: total,
      activeEmployees: active,
      inactiveEmployees: inactive,
      byDepartment: byDept.map((d:any)=>({ department: d._id, count: d.count })),
      pendingLeaveRequests: pendingLeave,
      recentlyAdded: recent.map((u:any)=>({ id: String(u._id), fullName: u.fullName, role: u.role, createdAt: u.createdAt })),
    }
  });
}));

adminStaffRouter.get("/leave-requests", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const filter: any = {};
  if (status) filter.status = status;
  const docs = await LeaveRequestModel.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  const userIds = docs.map((d:any)=>d.userId);
  const users = await UserModel.find({ _id: { $in: userIds } }).select("fullName email role").lean();
  const userMap = new Map(users.map((u:any)=>[String(u._id), u]));
  return ok(res, { leaveRequests: docs.map((d:any)=>({ ...d, id: String(d._id), user: userMap.get(String(d.userId)) || null })) });
}));

adminStaffRouter.post("/leave-requests", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const schema = z.object({ userId: z.string().min(1), startDate: z.string().min(1), endDate: z.string().min(1), type: z.string().optional(), reason: z.string().optional().nullable() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid leave request", parsed.error.issues);
  const user = await UserModel.findById(parsed.data.userId);
  if (!user) throw notFound("Staff user not found");
  const profile = await EmployeeProfileModel.findOne({ userId: user._id });
  if (!profile) throw badRequest("Employee profile not found for user");
  const start = new Date(parsed.data.startDate); const end = new Date(parsed.data.endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) throw badRequest("Invalid leave date range");
  const overlap = await LeaveRequestModel.findOne({ userId: user._id, status: { $in: ["PENDING","APPROVED"] }, startDate: { $lte: end }, endDate: { $gte: start } });
  if (overlap) throw conflict("Conflicting leave request exists");
  const doc = await LeaveRequestModel.create({ userId: user._id, employeeId: profile._id, startDate: start, endDate: end, type: parsed.data.type || "GENERAL", reason: parsed.data.reason || null, status: "PENDING" });
  await recordAudit({ actor: req.authUser as any, action: "LEAVE_REQUEST_CREATE", resourceType: "LeaveRequest", resourceId: String(doc._id), after: doc.toObject() as any });
  return ok(res, { leaveRequest: { ...doc.toObject(), id: String(doc._id) } }, 201);
}));

adminStaffRouter.patch("/leave-requests/:id", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const doc = await LeaveRequestModel.findById(req.params.id);
  if (!doc) throw notFound("Leave request not found");
  const status = req.body?.status;
  if (!LEAVE_STATUSES.includes(status)) throw badRequest("Invalid status");
  if (doc.status !== "PENDING") throw conflict("Only pending leave requests can be reviewed");
  if (status === "REJECTED" && !String(req.body?.reviewNote || "").trim()) throw badRequest("Rejection reason is required");
  doc.status = status;
  doc.reviewedBy = req.authUser?.id as any;
  doc.reviewedAt = new Date();
  doc.reviewNote = req.body?.reviewNote || null;
  await doc.save();
  await recordAudit({ actor: req.authUser as any, action: "LEAVE_REQUEST_REVIEW", resourceType: "LeaveRequest", resourceId: String(doc._id), after: doc.toObject() as any });
  return ok(res, { leaveRequest: { ...doc.toObject(), id: String(doc._id) } });
}));

adminStaffRouter.get("/", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const q = req.query as any;
  const page = Math.max(1, Number(q.page || 1));
  const limit = Math.min(100, Math.max(1, Number(q.limit || 20)));
  const skip = (page-1)*limit;
  const filter: any = { role: { $in: [ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF, ROLES.RIDER] } };
  if (q.role) filter.role = q.role;
  if (q.accountStatus) filter.accountStatus = q.accountStatus;
  if (q.search) {
    const s = String(q.search).trim();
    filter.$or = [{ fullName: { $regex: s, $options: "i" } }, { email: { $regex: s, $options: "i" } }, { phone: { $regex: s, $options: "i" } }];
  }
  // department filter requires profile lookup
  let userIdsByDept: any = null;
  if (q.department) {
    const profiles = await EmployeeProfileModel.find({ department: q.department }).select("userId").lean();
    userIdsByDept = profiles.map((p:any)=>p.userId);
    filter._id = { $in: userIdsByDept };
  }
  const sortMap: any = { name_asc: { fullName: 1 }, name_desc: { fullName: -1 }, newest: { createdAt: -1 }, oldest: { createdAt: 1 } };
  const sort = sortMap[q.sort || "newest"] || { createdAt: -1 };
  const [users, total] = await Promise.all([UserModel.find(filter).sort(sort).skip(skip).limit(limit).lean(), UserModel.countDocuments(filter)]);
  const profiles = await EmployeeProfileModel.find({ userId: { $in: users.map((u:any)=>u._id) } }).lean();
  const pMap = new Map(profiles.map((p:any)=>[String(p.userId), p]));
  const staff = users.map((u:any)=>({ ...({ id: String(u._id), fullName: u.fullName, email: u.email, phone: u.phone ?? null, role: u.role, accountStatus: u.accountStatus, createdAt: u.createdAt }), employee: pMap.get(String(u._id)) ? { ...pMap.get(String(u._id)), id: String(pMap.get(String(u._id))._id) } : null }));
  return ok(res, { staff, total, page, limit });
}));

adminStaffRouter.get("/:id", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const user = await UserModel.findById(req.params.id).lean();
  if (!user) throw notFound("Staff user not found");
  return ok(res, { staff: await buildStaffView(user) });
}));

adminStaffRouter.get("/:id/activity", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const userId = String(req.params.id);
  const logs = await AuditLogModel.find({ $or: [{ actorId: userId }, { resourceId: userId, resourceType: "User" }, { resourceId: userId, resourceType: "EmployeeProfile" }] }).sort({ createdAt: -1 }).limit(100).lean();
  return ok(res, { activity: logs.map((l:any)=>({ ...l, id: String(l._id) })) });
}));

adminStaffRouter.post("/", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const parsed = createStaffSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid staff payload", parsed.error.issues);
  const existing = await UserModel.findOne({ email: parsed.data.email.toLowerCase() });
  if (existing) throw conflict("Email already in use");
  const passwordHash = await hashPassword(parsed.data.password);
  const user = await UserModel.create({ fullName: parsed.data.fullName, email: parsed.data.email.toLowerCase(), phone: parsed.data.phone || null, passwordHash, role: parsed.data.role, accountStatus: parsed.data.accountStatus || ACCOUNT_STATUSES.ACTIVE });
  await AdminUserModel.create({ userId: user._id, adminRole: parsed.data.role, permissions: parsed.data.role === ROLES.ADMIN ? ["*"] : [], accountStatus: user.accountStatus });
  const profile = await EmployeeProfileModel.create({
    userId: user._id,
    employeeId: parsed.data.employeeId || makeEmployeeId(),
    department: parsed.data.department || (parsed.data.role === ROLES.KITCHEN_STAFF ? "Kitchen" : parsed.data.role === ROLES.RIDER ? "Delivery" : "Administration"),
    jobTitle: parsed.data.jobTitle || parsed.data.role,
    employmentType: parsed.data.employmentType || "FULL_TIME",
    employmentStatus: parsed.data.employmentStatus || "ACTIVE",
    startDate: parsed.data.startDate ? new Date(parsed.data.startDate) : null,
    emergencyContactName: parsed.data.emergencyContactName || null,
    emergencyContactPhone: parsed.data.emergencyContactPhone || null,
    profilePhoto: parsed.data.profilePhoto || null,
    internalNotes: parsed.data.internalNotes || null,
  });
  await recordAudit({ actor: req.authUser as any, action: "STAFF_CREATE", resourceType: "User", resourceId: String(user._id), after: { id: String(user._id), email: user.email, role: user.role, employeeId: profile.employeeId } });
  return ok(res, { staff: await buildStaffView(user.toObject()) }, 201);
}));

adminStaffRouter.patch("/:id", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const id = String(req.params.id || "");
  const user = await UserModel.findById(id);
  if (!user) throw notFound("Staff user not found");
  const staffRoles = [ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF, ROLES.RIDER];
  if (!staffRoles.includes(user.role as any) && !req.body?.role) throw badRequest("Not a staff account");

  // prevent self-privilege escalation: cannot grant ADMIN if not ADMIN, and cannot change own role/status dangerously
  const actor = req.authUser as any;
  if (req.body?.role && req.body.role === ROLES.ADMIN && actor?.role !== ROLES.ADMIN) throw forbidden("Only admins can assign ADMIN role");
  if (String(actor?.id) === String(user._id) && req.body?.role && req.body.role !== user.role) throw forbidden("You cannot change your own role");
  if (String(actor?.id) === String(user._id) && req.body?.accountStatus && req.body.accountStatus !== ACCOUNT_STATUSES.ACTIVE) throw forbidden("You cannot deactivate your own account");

  const before = { role: user.role, accountStatus: user.accountStatus, fullName: user.fullName, phone: user.phone };
  if (typeof req.body?.fullName === "string") user.fullName = req.body.fullName.trim();
  if (typeof req.body?.phone === "string" || req.body?.phone === null) user.phone = req.body.phone;
  if (req.body?.role && staffRoles.includes(req.body.role)) user.role = req.body.role;
  if (req.body?.accountStatus && Object.values(ACCOUNT_STATUSES).includes(req.body.accountStatus)) user.accountStatus = req.body.accountStatus;
  if (typeof req.body?.password === "string" && req.body.password.length >= 8) user.passwordHash = await hashPassword(req.body.password);
  await user.save();
  await AdminUserModel.findOneAndUpdate({ userId: user._id }, { adminRole: user.role, accountStatus: user.accountStatus, permissions: user.role === ROLES.ADMIN ? ["*"] : [] }, { upsert: true });

  const profilePatch: any = {};
  for (const k of ["department","jobTitle","employmentType","employmentStatus","emergencyContactName","emergencyContactPhone","profilePhoto","internalNotes","employeeId"]) {
    if (req.body?.[k] !== undefined) profilePatch[k] = req.body[k];
  }
  if (req.body?.startDate !== undefined) profilePatch.startDate = req.body.startDate ? new Date(req.body.startDate) : null;
  if (Object.keys(profilePatch).length > 0) {
    await EmployeeProfileModel.findOneAndUpdate({ userId: user._id }, { $set: profilePatch, $setOnInsert: { userId: user._id, employeeId: profilePatch.employeeId || makeEmployeeId(), department: profilePatch.department || "Other", jobTitle: profilePatch.jobTitle || user.role } }, { upsert: true, new: true });
  } else {
    await EmployeeProfileModel.findOneAndUpdate({ userId: user._id }, { $setOnInsert: { userId: user._id, employeeId: makeEmployeeId(), department: user.role === ROLES.KITCHEN_STAFF ? "Kitchen" : user.role === ROLES.RIDER ? "Delivery" : "Administration", jobTitle: user.role } }, { upsert: true });
  }

  await recordAudit({ actor: req.authUser as any, action: "STAFF_UPDATE", resourceType: "User", resourceId: id, before, after: { role: user.role, accountStatus: user.accountStatus, fullName: user.fullName, phone: user.phone } });
  return ok(res, { staff: await buildStaffView(user.toObject()) });
}));
