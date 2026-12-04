import { Router } from "express";
import { z } from "zod";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest, conflict, notFound } from "../../utils/errors.js";
import { ReservationModel } from "./reservation.model.js";
import { BusinessSettingsModel } from "../settings/business-settings.model.js";
import { recordAudit } from "../audit/audit.service.js";

export const adminReservationRouter = Router();

const STATUSES = ["PENDING","CONFIRMED","CANCELLED","REJECTED","COMPLETED","CHECKED_IN","NO_SHOW"] as const;
type RStatus = typeof STATUSES[number];

const reservationSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(30),
  email: z.string().trim().email().max(255).optional().or(z.literal("")).nullable(),
  partySize: z.number().int().min(1).max(100),
  date: z.string().trim().min(1),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  durationMinutes: z.number().int().min(15).max(480).optional(),
  status: z.enum(STATUSES).optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
  internalNotes: z.string().trim().max(1000).optional().nullable(),
});

function makeRef() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}`;
  return `RES-${ymd}-${Math.random().toString(36).slice(2,8).toUpperCase()}`;
}

async function getResSettings() {
  const s: any = await BusinessSettingsModel.findOne({ key: "default" }).lean();
  return s?.reservations ?? { enabled: true, maxPartySize: 12, defaultDurationMinutes: 90, minLeadMinutes: 60, maxAdvanceDays: 60, dailyCapacity: 40, slotIntervalMinutes: 30 };
}

function toMinutes(t: string) { const [h,m]=t.split(":").map(Number); return h*60+m; }
function overlaps(aStart:number,aDur:number,bStart:number,bDur:number){ const aEnd=aStart+aDur; const bEnd=bStart+bDur; return aStart < bEnd && bStart < aEnd; }
function dayNameFromDate(dateStr:string){ const d=new Date(dateStr+"T00:00:00"); return ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][d.getDay()]; }

async function validateAvailability(input: { date:string; time:string; partySize:number; durationMinutes:number; ignoreId?:string }) {
  const rs = await getResSettings();
  if (rs.enabled === false) throw conflict("Reservations are currently disabled");
  if (input.partySize > (rs.maxPartySize ?? 12)) throw badRequest(`Party size exceeds maximum of ${rs.maxPartySize ?? 12}`);
  const now = new Date();
  const dt = new Date(`${input.date}T${input.time}:00`);
  if (Number.isNaN(dt.getTime())) throw badRequest("Invalid reservation date/time");
  const leadMs = (rs.minLeadMinutes ?? 60) * 60 * 1000;
  if (dt.getTime() < now.getTime() + leadMs) throw badRequest("Reservation does not meet minimum lead time");
  const maxMs = (rs.maxAdvanceDays ?? 60) * 24 * 60 * 60 * 1000;
  if (dt.getTime() > now.getTime() + maxMs) throw badRequest("Reservation exceeds maximum advance booking period");

  const settings: any = await BusinessSettingsModel.findOne({ key: "default" }).lean();
  const hours = Array.isArray(settings?.openingHours) ? settings.openingHours : [];
  const day = dayNameFromDate(input.date);
  const dayCfg = hours.find((h:any)=>h.day===day);
  if (dayCfg) {
    if (dayCfg.closed) throw conflict("Restaurant is closed on selected date");
    const start = toMinutes(input.time);
    const open = toMinutes(dayCfg.open);
    const close = toMinutes(dayCfg.close);
    const end = start + input.durationMinutes;
    if (start < open || end > close) throw conflict("Reservation is outside operating hours");
  }

  const activeStatuses = ["PENDING","CONFIRMED","CHECKED_IN"];
  const sameDay = await ReservationModel.find({ date: input.date, status: { $in: activeStatuses }, ...(input.ignoreId ? { _id: { $ne: input.ignoreId } } : {}) }).lean();
  const start = toMinutes(input.time);
  const overlappingGuests = sameDay.filter((r:any)=>overlaps(start, input.durationMinutes, toMinutes(r.time), r.durationMinutes || (rs.defaultDurationMinutes ?? 90))).reduce((s:number,r:any)=>s + (r.partySize||0), 0);
  const dailyCapacity = rs.dailyCapacity ?? 40;
  if (overlappingGuests + input.partySize > dailyCapacity) throw conflict("No availability for the selected time/party size");
}

function historyEntry(action: string, status: string, actor: any, note?: string | null) {
  return { action, status, note: note ?? null, actorId: actor?.id || null, actorRole: actor?.role || null, createdAt: new Date() };
}

function mapRes(d: any) {
  return { ...d, id: String(d._id), reference: d.reference || String(d._id) };
}

const ALLOWED: Record<RStatus, RStatus[]> = {
  PENDING: ["CONFIRMED","REJECTED","CANCELLED"],
  CONFIRMED: ["CHECKED_IN","CANCELLED","NO_SHOW","COMPLETED"],
  CHECKED_IN: ["COMPLETED","NO_SHOW"],
  COMPLETED: [],
  CANCELLED: [],
  REJECTED: [],
  NO_SHOW: [],
};

adminReservationRouter.get("/", requirePermission(PERMISSIONS.ADMIN_RESERVATIONS_READ), asyncHandler(async (req, res) => {
  const q = req.query as any;
  const page = Math.max(1, Number(q.page || 1));
  const limit = Math.min(100, Math.max(1, Number(q.limit || 20)));
  const skip = (page-1)*limit;
  const filter: any = {};
  if (q.status) filter.status = q.status;
  if (q.date) filter.date = q.date;
  if (q.from || q.to) { filter.date = { ...(filter.date ? { $eq: filter.date } : {}) }; if (q.from) filter.date.$gte = q.from; if (q.to) filter.date.$lte = q.to; if (q.date) filter.date = q.date; }
  if (q.partySizeMin) filter.partySize = { ...(filter.partySize||{}), $gte: Number(q.partySizeMin) };
  if (q.partySizeMax) filter.partySize = { ...(filter.partySize||{}), $lte: Number(q.partySizeMax) };
  if (q.search) {
    const s = String(q.search).trim();
    filter.$or = [{ customerName: { $regex: s, $options: "i" } }, { phone: { $regex: s, $options: "i" } }, { email: { $regex: s, $options: "i" } }, { reference: { $regex: s, $options: "i" } }];
  }
  const sortMap: any = { newest: { createdAt: -1 }, oldest: { createdAt: 1 }, date_asc: { date: 1, time: 1 }, date_desc: { date: -1, time: -1 } };
  const sort = sortMap[q.sort || "date_asc"] || { date: 1, time: 1 };

  const [docs, total, statusAgg] = await Promise.all([
    ReservationModel.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    ReservationModel.countDocuments(filter),
    ReservationModel.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
  ]);
  const counts = new Map(statusAgg.map((r:any)=>[r._id, r.count]));
  const today = new Date().toISOString().slice(0,10);
  const todayCount = await ReservationModel.countDocuments({ date: today, status: { $nin: ["CANCELLED","REJECTED"] } });
  const stats = {
    today: todayCount,
    upcoming: await ReservationModel.countDocuments({ date: { $gte: today }, status: { $in: ["PENDING","CONFIRMED"] } }),
    pending: counts.get("PENDING")||0,
    confirmed: counts.get("CONFIRMED")||0,
    checkedIn: counts.get("CHECKED_IN")||0,
    completed: counts.get("COMPLETED")||0,
    cancelled: (counts.get("CANCELLED")||0) + (counts.get("REJECTED")||0),
    noShow: counts.get("NO_SHOW")||0,
  };
  return ok(res, { reservations: docs.map(mapRes), total, page, limit, stats });
}));

adminReservationRouter.get("/:id", requirePermission(PERMISSIONS.ADMIN_RESERVATIONS_READ), asyncHandler(async (req, res) => {
  const doc = await ReservationModel.findById(req.params.id).lean();
  if (!doc) throw notFound("Reservation not found");
  return ok(res, { reservation: mapRes(doc) });
}));

adminReservationRouter.post("/", requirePermission(PERMISSIONS.ADMIN_RESERVATIONS_MANAGE), asyncHandler(async (req, res) => {
  const parsed = reservationSchema.safeParse(req.body);
  if (!parsed.success) throw badRequest("Invalid reservation payload", parsed.error.issues);
  const rs = await getResSettings();
  const durationMinutes = parsed.data.durationMinutes ?? rs.defaultDurationMinutes ?? 90;
  await validateAvailability({ date: parsed.data.date, time: parsed.data.time, partySize: parsed.data.partySize, durationMinutes });
  const status = (parsed.data.status || "PENDING") as RStatus;
  const doc = await ReservationModel.create({
    ...parsed.data,
    reference: makeRef(),
    email: parsed.data.email || null,
    durationMinutes,
    status,
    statusHistory: [historyEntry("CREATED", status, req.authUser, "Reservation created")],
  });
  await recordAudit({ actor: req.authUser as any, action: "RESERVATION_CREATE", resourceType: "Reservation", resourceId: String(doc._id), after: doc.toObject() as any });
  return ok(res, { reservation: mapRes(doc.toObject()) }, 201);
}));

adminReservationRouter.patch("/:id", requirePermission(PERMISSIONS.ADMIN_RESERVATIONS_MANAGE), asyncHandler(async (req, res) => {
  const id = String(req.params.id || "");
  const doc = await ReservationModel.findById(id);
  if (!doc) throw notFound("Reservation not found");
  const before = doc.toObject();
  const body = req.body || {};

  const nextStatus = body.status as RStatus | undefined;
  if (nextStatus && nextStatus !== doc.status) {
    const allowed = ALLOWED[doc.status as RStatus] || [];
    if (!allowed.includes(nextStatus)) throw conflict(`Cannot transition reservation from ${doc.status} to ${nextStatus}`);
    if ((nextStatus === "CANCELLED" || nextStatus === "REJECTED") && !String(body.reason || body.cancellationReason || body.rejectionReason || "").trim()) {
      throw badRequest("Reason is required for cancellation/rejection");
    }
    doc.status = nextStatus;
    if (nextStatus === "CANCELLED") doc.cancellationReason = String(body.reason || body.cancellationReason || "").trim();
    if (nextStatus === "REJECTED") doc.rejectionReason = String(body.reason || body.rejectionReason || "").trim();
    doc.statusHistory.push(historyEntry("STATUS_CHANGE", nextStatus, req.authUser, String(body.reason || body.note || "").trim() || null));
  }

  const wantsReschedule = (body.date && body.date !== doc.date) || (body.time && body.time !== doc.time);
  const nextDate = body.date ?? doc.date;
  const nextTime = body.time ?? doc.time;
  const nextPartySize = body.partySize !== undefined ? Number(body.partySize) : doc.partySize;
  const nextDuration = body.durationMinutes !== undefined ? Number(body.durationMinutes) : (doc.durationMinutes || 90);

  if (wantsReschedule || (body.partySize !== undefined && nextPartySize !== doc.partySize)) {
    await validateAvailability({ date: nextDate, time: nextTime, partySize: nextPartySize, durationMinutes: nextDuration, ignoreId: id });
    if (wantsReschedule) {
      doc.statusHistory.push(historyEntry("RESCHEDULED", doc.status, req.authUser, `Rescheduled from ${doc.date} ${doc.time} to ${nextDate} ${nextTime}`));
    }
    if (body.partySize !== undefined && nextPartySize !== doc.partySize) {
      doc.statusHistory.push(historyEntry("PARTY_SIZE_CHANGED", doc.status, req.authUser, `Party size changed from ${doc.partySize} to ${nextPartySize}`));
    }
  }

  if (body.customerName !== undefined) doc.customerName = String(body.customerName);
  if (body.phone !== undefined) doc.phone = String(body.phone);
  if (body.email !== undefined) doc.email = body.email || null;
  if (body.partySize !== undefined) doc.partySize = nextPartySize;
  if (body.date !== undefined) doc.date = nextDate;
  if (body.time !== undefined) doc.time = nextTime;
  if (body.durationMinutes !== undefined) doc.durationMinutes = nextDuration;
  if (body.notes !== undefined) doc.notes = body.notes || null;
  if (body.internalNotes !== undefined) {
    doc.internalNotes = body.internalNotes || null;
    doc.statusHistory.push(historyEntry("INTERNAL_NOTES_UPDATED", doc.status, req.authUser, "Internal notes updated"));
  }

  await doc.save();
  await recordAudit({ actor: req.authUser as any, action: "RESERVATION_UPDATE", resourceType: "Reservation", resourceId: id, before: before as any, after: doc.toObject() as any });
  return ok(res, { reservation: mapRes(doc.toObject()) });
}));
