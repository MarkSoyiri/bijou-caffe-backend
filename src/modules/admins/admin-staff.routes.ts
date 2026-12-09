import { Router } from "express";
import { z } from "zod";
import { PERMISSIONS, ROLES, ACCOUNT_STATUSES, ROLE_PERMISSIONS, RIDER_AVAILABILITY } from "@bijou/shared";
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
import { StaffAvailabilityModel, StaffClockRecordModel, AVAILABILITY_STATUSES, AVAILABILITY_TYPES } from "./staff-availability.model.js";
import { AuditLogModel } from "../audit/audit.model.js";
import { RiderModel } from "../riders/rider.model.js";

export const adminStaffRouter = Router();

const STAFF_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF, ROLES.RIDER] as const;
const ASSIGNABLE_ROLES = [ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF, ROLES.RIDER] as const;

const createStaffSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().min(7).max(30).optional().nullable(),
  password: z.string().min(8).max(128).optional(),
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

const patchStaffSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  password: z.string().min(8).max(128).optional(),
  role: z.enum([ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF, ROLES.RIDER]).optional(),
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

const availabilitySchema = z.object({
  userId: z.string().min(1),
  type: z.enum(AVAILABILITY_TYPES),
  dayOfWeek: z.number().int().min(0).max(6).optional().nullable(),
  date: z.string().optional().nullable(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  status: z.enum(AVAILABILITY_STATUSES).optional(),
  notes: z.string().trim().max(500).optional().nullable(),
}).superRefine((v, ctx) => {
  if (v.type === "WEEKLY" && (v.dayOfWeek === null || v.dayOfWeek === undefined)) {
    ctx.addIssue({ code: "custom", message: "dayOfWeek is required for WEEKLY availability" });
  }
  if (v.type === "DATE" && !v.date) {
    ctx.addIssue({ code: "custom", message: "date is required for DATE availability" });
  }
  if (v.startTime >= v.endTime) {
    ctx.addIssue({ code: "custom", message: "startTime must be before endTime" });
  }
});

function makeEmployeeId() { return `EMP-${Date.now().toString().slice(-6)}-${Math.random().toString(36).slice(2,5).toUpperCase()}`; }

function isStaffRole(role: string) { return (STAFF_ROLES as readonly string[]).includes(role); }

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

function assertCanManageActorTarget(actor: any, targetUserId: string, nextRole?: string, nextAccountStatus?: string) {
  if (nextRole === ROLES.ADMIN && actor?.role !== ROLES.ADMIN) throw forbidden("Only admins can assign ADMIN role");
  if (String(actor?.id) === String(targetUserId) && nextRole && nextRole !== actor?.role) throw forbidden("You cannot change your own role");
  if (String(actor?.id) === String(targetUserId) && nextAccountStatus && nextAccountStatus !== ACCOUNT_STATUSES.ACTIVE) throw forbidden("You cannot deactivate or suspend your own account");
}

async function ensureEmployeeProfile(user: any, patch: any = {}) {
  const existing = await EmployeeProfileModel.findOne({ userId: user._id });
  if (existing) return existing;
  return EmployeeProfileModel.create({
    userId: user._id,
    employeeId: patch.employeeId || makeEmployeeId(),
    department: patch.department || (user.role === ROLES.KITCHEN_STAFF ? "Kitchen" : user.role === ROLES.RIDER ? "Delivery" : user.role === ROLES.MANAGER ? "Management" : "Administration"),
    jobTitle: patch.jobTitle || user.role,
    employmentType: patch.employmentType || "FULL_TIME",
    employmentStatus: patch.employmentStatus || "ACTIVE",
    startDate: patch.startDate ? new Date(patch.startDate) : null,
    emergencyContactName: patch.emergencyContactName || null,
    emergencyContactPhone: patch.emergencyContactPhone || null,
    profilePhoto: patch.profilePhoto || null,
    internalNotes: patch.internalNotes || null,
  });
}

async function ensureRiderProfileForStaffUser(user: any) {
  if (user.role !== ROLES.RIDER) return null;
  const existing = await RiderModel.findOne({ userId: user._id });
  if (existing) {
    // Keep account status in sync; do not override approval/availability decisions made in Riders admin.
    if (existing.accountStatus !== user.accountStatus) {
      existing.accountStatus = user.accountStatus;
      await existing.save();
    }
    return existing;
  }
  return RiderModel.create({
    userId: user._id,
    vehicleType: null,
    vehicleRegistration: null,
    profilePhoto: null,
    availability: RIDER_AVAILABILITY.OFFLINE,
    accountStatus: user.accountStatus || ACCOUNT_STATUSES.ACTIVE,
    approvalStatus: "PENDING",
  });
}

/** Role management (read/assign). Custom roles are not supported by the current static RBAC architecture. */
adminStaffRouter.get("/roles", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (_req, res) => {
  const roles = Object.values(ROLES).map((role) => ({
    role,
    permissions: ROLE_PERMISSIONS[role] || [],
    assignable: (ASSIGNABLE_ROLES as readonly string[]).includes(role),
    builtIn: true,
  }));
  return ok(res, {
    roles,
    customRolesSupported: false,
    note: "Roles and permissions are currently defined in shared RBAC constants. Assignment is supported; custom role creation requires an RBAC architecture extension.",
  });
}));

adminStaffRouter.post("/roles/assign", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const schema = z.object({ userId: z.string().min(1), role: z.enum([ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF, ROLES.RIDER]) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid role assignment payload", parsed.error.issues);
  const user = await UserModel.findById(parsed.data.userId);
  if (!user) throw notFound("Staff user not found");
  if (!isStaffRole(user.role) && user.role !== ROLES.CUSTOMER) throw badRequest("Unsupported account role");
  assertCanManageActorTarget(req.authUser, String(user._id), parsed.data.role, undefined);
  const before = { role: user.role };
  user.role = parsed.data.role;
  await user.save();
  await AdminUserModel.findOneAndUpdate({ userId: user._id }, { adminRole: user.role, accountStatus: user.accountStatus, permissions: user.role === ROLES.ADMIN ? ["*"] : [] }, { upsert: true });
  await ensureEmployeeProfile(user, {});
  await ensureRiderProfileForStaffUser(user);
  await recordAudit({ actor: req.authUser as any, action: "STAFF_ROLE_ASSIGN", resourceType: "User", resourceId: String(user._id), before, after: { role: user.role } });
  return ok(res, { staff: await buildStaffView(user.toObject()) });
}));

adminStaffRouter.get("/stats", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (_req, res) => {
  const [total, active, inactive, byDept, pendingLeave, recent, recentActivity] = await Promise.all([
    UserModel.countDocuments({ role: { $in: STAFF_ROLES as any } }),
    UserModel.countDocuments({ role: { $in: STAFF_ROLES as any }, accountStatus: ACCOUNT_STATUSES.ACTIVE }),
    UserModel.countDocuments({ role: { $in: STAFF_ROLES as any }, accountStatus: { $ne: ACCOUNT_STATUSES.ACTIVE } }),
    EmployeeProfileModel.aggregate([{ $group: { _id: "$department", count: { $sum: 1 } } }]),
    LeaveRequestModel.countDocuments({ status: "PENDING" }),
    UserModel.find({ role: { $in: STAFF_ROLES as any } }).sort({ createdAt: -1 }).limit(5).lean(),
    AuditLogModel.find({ resourceType: { $in: ["User", "EmployeeProfile", "LeaveRequest", "StaffAvailability", "StaffClockRecord"] }, action: { $regex: /^(STAFF_|LEAVE_|AVAILABILITY_|CLOCK_)/ } }).sort({ createdAt: -1 }).limit(8).lean(),
  ]);
  return ok(res, {
    stats: {
      totalEmployees: total,
      activeEmployees: active,
      inactiveEmployees: inactive,
      byDepartment: byDept.map((d:any)=>({ department: d._id, count: d.count })),
      pendingLeaveRequests: pendingLeave,
      recentlyAdded: recent.map((u:any)=>({ id: String(u._id), fullName: u.fullName, role: u.role, createdAt: u.createdAt })),
      recentActivity: recentActivity.map((a:any)=>({ id: String(a._id), action: a.action, resourceType: a.resourceType, resourceId: a.resourceId, actorEmail: a.actorEmail, createdAt: a.createdAt })),
    }
  });
}));

/** Leave management */
adminStaffRouter.get("/leave-requests", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const userId = typeof req.query.userId === "string" ? req.query.userId : undefined;
  const filter: any = {};
  if (status) filter.status = status;
  if (userId) filter.userId = userId;
  const docs = await LeaveRequestModel.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  const userIds = docs.map((d:any)=>d.userId);
  const users = await UserModel.find({ _id: { $in: userIds } }).select("fullName email role").lean();
  const userMap = new Map(users.map((u:any)=>[String(u._id), u]));
  return ok(res, { leaveRequests: docs.map((d:any)=>({ ...d, id: String(d._id), user: userMap.get(String(d.userId)) || null })) });
}));

adminStaffRouter.post("/leave-requests", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const schema = z.object({ userId: z.string().min(1), startDate: z.string().min(1), endDate: z.string().min(1), type: z.string().trim().max(60).optional(), reason: z.string().trim().max(1000).optional().nullable() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid leave request", parsed.error.issues);
  const user = await UserModel.findById(parsed.data.userId);
  if (!user) throw notFound("Staff user not found");
  if (!isStaffRole(user.role)) throw badRequest("Leave requests can only be created for staff accounts");
  const profile = await ensureEmployeeProfile(user);
  const start = new Date(parsed.data.startDate); const end = new Date(parsed.data.endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) throw badRequest("Invalid leave date range");
  const overlap = await LeaveRequestModel.findOne({ userId: user._id, status: { $in: ["PENDING","APPROVED"] }, startDate: { $lte: end }, endDate: { $gte: start } }).lean();
  if (overlap) throw conflict("Conflicting leave request exists for this date range");
  const doc = await LeaveRequestModel.create({ userId: user._id, employeeId: profile._id, startDate: start, endDate: end, type: (parsed.data.type || "GENERAL").toUpperCase(), reason: parsed.data.reason || null, status: "PENDING" });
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
  if (status === "APPROVED") {
    const overlap = await LeaveRequestModel.findOne({ _id: { $ne: doc._id }, userId: doc.userId, status: "APPROVED", startDate: { $lte: doc.endDate }, endDate: { $gte: doc.startDate } }).lean();
    if (overlap) throw conflict("Another approved leave request overlaps this date range");
  }
  const before = { status: doc.status };
  doc.status = status;
  doc.reviewedBy = req.authUser?.id as any;
  doc.reviewedAt = new Date();
  doc.reviewNote = req.body?.reviewNote ? String(req.body.reviewNote).trim() : null;
  await doc.save();
  await recordAudit({ actor: req.authUser as any, action: "LEAVE_REQUEST_REVIEW", resourceType: "LeaveRequest", resourceId: String(doc._id), before, after: { status: doc.status, reviewNote: doc.reviewNote } });
  return ok(res, { leaveRequest: { ...doc.toObject(), id: String(doc._id) } });
}));

/** Availability */
adminStaffRouter.get("/availability", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const userId = typeof req.query.userId === "string" ? req.query.userId : undefined;
  const filter: any = {};
  if (userId) filter.userId = userId;
  const records = await StaffAvailabilityModel.find(filter).sort({ type: 1, dayOfWeek: 1, date: 1, startTime: 1 }).limit(500).lean();
  const userIds = [...new Set(records.map((r:any)=>String(r.userId)))];
  const users = await UserModel.find({ _id: { $in: userIds } }).select("fullName email role").lean();
  const userMap = new Map(users.map((u:any)=>[String(u._id), u]));
  return ok(res, { availability: records.map((r:any)=>({ ...r, id: String(r._id), user: userMap.get(String(r.userId)) || null })) });
}));

adminStaffRouter.post("/availability", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const parsed = availabilitySchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid availability payload", parsed.error.issues);
  const user = await UserModel.findById(parsed.data.userId);
  if (!user) throw notFound("Staff user not found");
  if (!isStaffRole(user.role)) throw badRequest("Availability can only be set for staff accounts");
  const profile = await ensureEmployeeProfile(user);
  const date = parsed.data.date ? new Date(parsed.data.date) : null;
  if (parsed.data.type === "DATE" && (!date || Number.isNaN(date.getTime()))) throw badRequest("Invalid date");
  const doc = await StaffAvailabilityModel.create({
    userId: user._id,
    employeeId: profile._id,
    type: parsed.data.type,
    dayOfWeek: parsed.data.type === "WEEKLY" ? parsed.data.dayOfWeek ?? null : null,
    date: parsed.data.type === "DATE" ? date : null,
    startTime: parsed.data.startTime,
    endTime: parsed.data.endTime,
    status: parsed.data.status || "AVAILABLE",
    notes: parsed.data.notes || null,
  });
  await recordAudit({ actor: req.authUser as any, action: "AVAILABILITY_CREATE", resourceType: "StaffAvailability", resourceId: String(doc._id), after: doc.toObject() as any });
  return ok(res, { availability: { ...doc.toObject(), id: String(doc._id) } }, 201);
}));

adminStaffRouter.delete("/availability/:id", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const doc = await StaffAvailabilityModel.findById(req.params.id);
  if (!doc) throw notFound("Availability record not found");
  await doc.deleteOne();
  await recordAudit({ actor: req.authUser as any, action: "AVAILABILITY_DELETE", resourceType: "StaffAvailability", resourceId: String(req.params.id), before: doc.toObject() as any });
  return ok(res, { deleted: true });
}));

/** Staff directory */
adminStaffRouter.get("/", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const q = req.query as any;
  const page = Math.max(1, Number(q.page || 1));
  const limit = Math.min(100, Math.max(1, Number(q.limit || 20)));
  const skip = (page-1)*limit;
  const filter: any = { role: { $in: STAFF_ROLES as any } };
  if (q.role && (STAFF_ROLES as readonly string[]).includes(String(q.role))) filter.role = q.role;
  if (q.accountStatus && Object.values(ACCOUNT_STATUSES).includes(q.accountStatus)) filter.accountStatus = q.accountStatus;
  const search = String(q.search || q.q || "").trim();
  if (search) {
    filter.$or = [
      { fullName: { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } },
      { phone: { $regex: search, $options: "i" } },
    ];
  }
  let profileFilter: any = null;
  if (q.department && (EMPLOYEE_DEPARTMENTS as readonly string[]).includes(String(q.department))) {
    profileFilter = { ...(profileFilter || {}), department: q.department };
  }
  if (q.employmentStatus && (EMPLOYMENT_STATUSES as readonly string[]).includes(String(q.employmentStatus))) {
    profileFilter = { ...(profileFilter || {}), employmentStatus: q.employmentStatus };
  }
  // employeeId search support
  let employeeIdUserIds: any[] | null = null;
  if (search) {
    const byEmployeeId = await EmployeeProfileModel.find({ employeeId: { $regex: search, $options: "i" } }).select("userId").lean();
    if (byEmployeeId.length > 0) employeeIdUserIds = byEmployeeId.map((p:any)=>p.userId);
  }
  if (profileFilter) {
    const profiles = await EmployeeProfileModel.find(profileFilter).select("userId").lean();
    const deptIds = new Set(profiles.map((p:any)=>String(p.userId)));
    if (employeeIdUserIds) {
      // intersect employeeId matches with dept/employment filter
      const intersected = employeeIdUserIds.filter((id:any)=>deptIds.has(String(id)));
      // also allow name/email/phone matches but still constrained by dept filter: use $and
      filter.$and = [...(filter.$and || []), { _id: { $in: Array.from(deptIds) } }];
      if (intersected.length > 0) {
        filter.$or = [...(filter.$or || []), { _id: { $in: intersected } }];
      }
    } else {
      filter.$and = [...(filter.$and || []), { _id: { $in: Array.from(deptIds) } }];
    }
  } else if (employeeIdUserIds) {
    filter.$or = [...(filter.$or || []), { _id: { $in: employeeIdUserIds } }];
  }
  const sortMap: Record<string, any> = { name_asc: { fullName: 1 }, name_desc: { fullName: -1 }, newest: { createdAt: -1 }, oldest: { createdAt: 1 }, role_asc: { role: 1, fullName: 1 } };
  const sort = sortMap[String(q.sort || "newest")] || { createdAt: -1 };
  const [users, total] = await Promise.all([UserModel.find(filter).sort(sort).skip(skip).limit(limit).lean(), UserModel.countDocuments(filter)]);
  const profiles = await EmployeeProfileModel.find({ userId: { $in: users.map((u:any)=>u._id) } }).lean();
  const pMap = new Map(profiles.map((p:any)=>[String(p.userId), p]));
  const staff = users.map((u:any)=>({
    id: String(u._id), fullName: u.fullName, email: u.email, phone: u.phone ?? null, role: u.role, accountStatus: u.accountStatus, createdAt: u.createdAt,
    employee: pMap.get(String(u._id)) ? { ...pMap.get(String(u._id)), id: String((pMap.get(String(u._id)) as any)._id) } : null,
  }));
  return ok(res, { staff, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
}));

adminStaffRouter.get("/:id/activity", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const userId = String(req.params.id);
  const user = await UserModel.findById(userId).select("_id role").lean();
  if (!user || !isStaffRole(String((user as any).role))) throw notFound("Staff user not found");
  const profile = await EmployeeProfileModel.findOne({ userId }).select("_id").lean();
  const ors: any[] = [
    { actorId: userId },
    { resourceId: userId, resourceType: "User" },
    { resourceId: userId, resourceType: "EmployeeProfile" },
  ];
  if (profile?._id) {
    ors.push({ resourceId: String(profile._id), resourceType: "EmployeeProfile" });
    ors.push({ resourceId: String(profile._id), resourceType: "LeaveRequest" });
  }
  const logs = await AuditLogModel.find({ $or: ors }).sort({ createdAt: -1 }).limit(100).lean();
  return ok(res, { activity: logs.map((l:any)=>({ ...l, id: String(l._id) })) });
}));

adminStaffRouter.get("/:id/leave-requests", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const userId = String(req.params.id);
  const docs = await LeaveRequestModel.find({ userId }).sort({ startDate: -1, createdAt: -1 }).limit(100).lean();
  return ok(res, { leaveRequests: docs.map((d:any)=>({ ...d, id: String(d._id) })) });
}));

adminStaffRouter.get("/:id/availability", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const userId = String(req.params.id);
  const records = await StaffAvailabilityModel.find({ userId }).sort({ type: 1, dayOfWeek: 1, date: 1, startTime: 1 }).lean();
  return ok(res, { availability: records.map((r:any)=>({ ...r, id: String(r._id) })) });
}));

adminStaffRouter.get("/:id/clock-records", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const userId = String(req.params.id);
  const records = await StaffClockRecordModel.find({ userId }).sort({ clockInAt: -1 }).limit(100).lean();
  return ok(res, { clockRecords: records.map((r:any)=>({ ...r, id: String(r._id) })) });
}));

adminStaffRouter.post("/:id/clock-in", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const user = await UserModel.findById(req.params.id);
  if (!user || !isStaffRole(user.role)) throw notFound("Staff user not found");
  const profile = await ensureEmployeeProfile(user);
  const open = await StaffClockRecordModel.findOne({ userId: user._id, clockOutAt: null }).sort({ clockInAt: -1 });
  if (open) throw conflict("Employee already has an active clock-in");
  const doc = await StaffClockRecordModel.create({ userId: user._id, employeeId: profile._id, clockInAt: new Date(), clockOutAt: null, notes: typeof req.body?.notes === "string" ? req.body.notes.slice(0, 500) : null });
  await recordAudit({ actor: req.authUser as any, action: "CLOCK_IN", resourceType: "StaffClockRecord", resourceId: String(doc._id), after: doc.toObject() as any });
  return ok(res, { clockRecord: { ...doc.toObject(), id: String(doc._id) } }, 201);
}));

adminStaffRouter.post("/:id/clock-out", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const user = await UserModel.findById(req.params.id);
  if (!user || !isStaffRole(user.role)) throw notFound("Staff user not found");
  const open = await StaffClockRecordModel.findOne({ userId: user._id, clockOutAt: null }).sort({ clockInAt: -1 });
  if (!open) throw conflict("No active clock-in found");
  open.clockOutAt = new Date();
  if (typeof req.body?.notes === "string") open.notes = req.body.notes.slice(0, 500);
  await open.save();
  await recordAudit({ actor: req.authUser as any, action: "CLOCK_OUT", resourceType: "StaffClockRecord", resourceId: String(open._id), after: open.toObject() as any });
  return ok(res, { clockRecord: { ...open.toObject(), id: String(open._id) } });
}));

adminStaffRouter.get("/:id", requirePermission(PERMISSIONS.ADMIN_STAFF_READ), asyncHandler(async (req, res) => {
  const user = await UserModel.findById(req.params.id).lean();
  if (!user) throw notFound("Staff user not found");
  if (!isStaffRole(String(user.role))) throw notFound("Staff user not found");
  return ok(res, { staff: await buildStaffView(user) });
}));

adminStaffRouter.post("/", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const parsed = createStaffSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid staff payload", parsed.error.issues);
  const email = parsed.data.email.toLowerCase();
  const existing = await UserModel.findOne({ email });

  let user;
  if (existing) {
    // Link existing user record where applicable; do not create duplicate auth credentials.
    const existingProfile = await EmployeeProfileModel.findOne({ userId: existing._id }).lean();
    if (existingProfile) throw conflict("An employee profile already exists for this user");
    if (existing.role === ROLES.CUSTOMER) throw conflict("Email belongs to a customer account. Use a different email or convert the account through a controlled admin flow.");
    if (!isStaffRole(existing.role) && parsed.data.role) {
      // allow only staff roles
    }
    assertCanManageActorTarget(req.authUser, String(existing._id), parsed.data.role, parsed.data.accountStatus);
    // Update existing staff user (no password overwrite unless provided)
    existing.fullName = parsed.data.fullName;
    existing.phone = parsed.data.phone || null;
    existing.role = parsed.data.role;
    existing.accountStatus = parsed.data.accountStatus || existing.accountStatus || ACCOUNT_STATUSES.ACTIVE;
    if (parsed.data.password) existing.passwordHash = await hashPassword(parsed.data.password);
    await existing.save();
    user = existing;
  } else {
    if (!parsed.data.password) throw badRequest("Password is required when creating a new staff account");
    assertCanManageActorTarget(req.authUser, "new", parsed.data.role, parsed.data.accountStatus);
    const passwordHash = await hashPassword(parsed.data.password);
    user = await UserModel.create({ fullName: parsed.data.fullName, email, phone: parsed.data.phone || null, passwordHash, role: parsed.data.role, accountStatus: parsed.data.accountStatus || ACCOUNT_STATUSES.ACTIVE });
  }

  await AdminUserModel.findOneAndUpdate({ userId: user._id }, { adminRole: user.role, permissions: user.role === ROLES.ADMIN ? ["*"] : [], accountStatus: user.accountStatus }, { upsert: true, setDefaultsOnInsert: true });
  const profile = await EmployeeProfileModel.findOneAndUpdate(
    { userId: user._id },
    { $setOnInsert: {
      userId: user._id,
      employeeId: parsed.data.employeeId || makeEmployeeId(),
      department: parsed.data.department || (parsed.data.role === ROLES.KITCHEN_STAFF ? "Kitchen" : parsed.data.role === ROLES.RIDER ? "Delivery" : parsed.data.role === ROLES.MANAGER ? "Management" : "Administration"),
      jobTitle: parsed.data.jobTitle || parsed.data.role,
      employmentType: parsed.data.employmentType || "FULL_TIME",
      employmentStatus: parsed.data.employmentStatus || "ACTIVE",
      startDate: parsed.data.startDate ? new Date(parsed.data.startDate) : null,
      emergencyContactName: parsed.data.emergencyContactName || null,
      emergencyContactPhone: parsed.data.emergencyContactPhone || null,
      profilePhoto: parsed.data.profilePhoto || null,
      internalNotes: parsed.data.internalNotes || null,
    } },
    { upsert: true, new: true }
  );

  await ensureRiderProfileForStaffUser(user);

  await recordAudit({ actor: req.authUser as any, action: existing ? "STAFF_LINK_EXISTING_USER" : "STAFF_CREATE", resourceType: "User", resourceId: String(user._id), after: { id: String(user._id), email: user.email, role: user.role, employeeId: (profile as any).employeeId } });
  return ok(res, { staff: await buildStaffView(user.toObject()) }, existing ? 200 : 201);
}));

adminStaffRouter.patch("/:id", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const id = String(req.params.id || "");
  const user = await UserModel.findById(id);
  if (!user) throw notFound("Staff user not found");
  if (!isStaffRole(user.role) && !req.body?.role) throw badRequest("Not a staff account");

  const parsed = patchStaffSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid staff update payload", parsed.error.issues);
  const body = parsed.data;

  assertCanManageActorTarget(req.authUser, String(user._id), body.role, body.accountStatus);
  if (body.role && !isStaffRole(body.role)) throw badRequest("Invalid staff role");

  const before = { role: user.role, accountStatus: user.accountStatus, fullName: user.fullName, phone: user.phone };
  if (typeof body.fullName === "string") user.fullName = body.fullName.trim();
  if (body.phone !== undefined) user.phone = body.phone || null;
  if (body.role) user.role = body.role;
  if (body.accountStatus) user.accountStatus = body.accountStatus;
  if (typeof body.password === "string" && body.password.length >= 8) user.passwordHash = await hashPassword(body.password);
  await user.save();
  await AdminUserModel.findOneAndUpdate({ userId: user._id }, { adminRole: user.role, accountStatus: user.accountStatus, permissions: user.role === ROLES.ADMIN ? ["*"] : [] }, { upsert: true });

  const profilePatch: any = {};
  for (const k of ["department","jobTitle","employmentType","employmentStatus","emergencyContactName","emergencyContactPhone","profilePhoto","internalNotes","employeeId"] as const) {
    if ((body as any)[k] !== undefined) profilePatch[k] = (body as any)[k];
  }
  if (body.startDate !== undefined) profilePatch.startDate = body.startDate ? new Date(body.startDate) : null;
  if (Object.keys(profilePatch).length > 0) {
    if (profilePatch.employeeId) {
      const dup = await EmployeeProfileModel.findOne({ employeeId: profilePatch.employeeId, userId: { $ne: user._id } }).lean();
      if (dup) throw conflict("Employee ID is already in use");
    }
    await EmployeeProfileModel.findOneAndUpdate(
      { userId: user._id },
      { $set: profilePatch, $setOnInsert: { userId: user._id, employeeId: profilePatch.employeeId || makeEmployeeId(), department: profilePatch.department || "Other", jobTitle: profilePatch.jobTitle || user.role } },
      { upsert: true, new: true }
    );
  } else {
    await ensureEmployeeProfile(user);
  }

  await ensureRiderProfileForStaffUser(user);

  await recordAudit({ actor: req.authUser as any, action: "STAFF_UPDATE", resourceType: "User", resourceId: id, before, after: { role: user.role, accountStatus: user.accountStatus, fullName: user.fullName, phone: user.phone } });
  if (before.role !== user.role) {
    await recordAudit({ actor: req.authUser as any, action: "STAFF_ROLE_CHANGE", resourceType: "User", resourceId: id, before: { role: before.role }, after: { role: user.role } });
  }
  return ok(res, { staff: await buildStaffView(user.toObject()) });
}));

adminStaffRouter.post("/:id/status", requirePermission(PERMISSIONS.ADMIN_STAFF_MANAGE), asyncHandler(async (req, res) => {
  const schema = z.object({ accountStatus: z.enum([ACCOUNT_STATUSES.ACTIVE, ACCOUNT_STATUSES.SUSPENDED, ACCOUNT_STATUSES.DISABLED]) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid status payload", parsed.error.issues);
  const user = await UserModel.findById(req.params.id);
  if (!user || !isStaffRole(user.role)) throw notFound("Staff user not found");
  assertCanManageActorTarget(req.authUser, String(user._id), undefined, parsed.data.accountStatus);
  const before = { accountStatus: user.accountStatus };
  user.accountStatus = parsed.data.accountStatus;
  await user.save();
  await AdminUserModel.findOneAndUpdate({ userId: user._id }, { adminRole: user.role, accountStatus: user.accountStatus, permissions: user.role === ROLES.ADMIN ? ["*"] : [] }, { upsert: true });
  // keep profile employmentStatus in sync for common cases
  const employmentStatus = parsed.data.accountStatus === ACCOUNT_STATUSES.ACTIVE ? "ACTIVE" : parsed.data.accountStatus === ACCOUNT_STATUSES.SUSPENDED ? "SUSPENDED" : "INACTIVE";
  await EmployeeProfileModel.findOneAndUpdate({ userId: user._id }, { $set: { employmentStatus } });
  await ensureRiderProfileForStaffUser(user);
  await recordAudit({ actor: req.authUser as any, action: "STAFF_STATUS_CHANGE", resourceType: "User", resourceId: String(user._id), before, after: { accountStatus: user.accountStatus, employmentStatus } });
  return ok(res, { staff: await buildStaffView(user.toObject()) });
}));
