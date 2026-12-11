import { Types } from "mongoose";
import {
  ACCOUNT_STATUSES,
  DELIVERY_STATUSES,
  FULFILMENT_TYPES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  RIDER_AVAILABILITY,
  ROLES,
  type DeliveryStatus,
  type OrderStatus,
} from "@bijou/shared";
import { badRequest, conflict, forbidden, notFound } from "../../utils/errors.js";
import { DeliveryModel, type DeliveryDocument } from "./delivery.model.js";
import { OrderModel } from "../orders/order.model.js";
import { RiderModel } from "../riders/rider.model.js";
import { UserModel } from "../users/user.model.js";
import { BusinessSettingsModel } from "../settings/business-settings.model.js";
import { emitOrderNotification, notifyUser } from "../notifications/notification.service.js";
import { sendPushToUser } from "../notifications/push.service.js";
import { emitToAdmins, emitToOrder, emitToRiderUser, emitToUser } from "../../sockets/emitter.js";

const DEFAULT_ASSIGNMENT_TIMEOUT_MS = 2 * 60 * 1000;

function toObjId(id: string) { return new Types.ObjectId(id); }

function deliveryHistory(status: DeliveryStatus, actor: { id?: string | null; role?: string | null }, note?: string | null) {
  return { status, note: note ?? null, actorId: actor.id ? toObjId(actor.id) : null, actorRole: actor.role ?? null, createdAt: new Date() };
}

async function getSettings() {
  return BusinessSettingsModel.findOne({ key: "default" }).lean();
}

function orderStatusForDeliveryStatus(status: DeliveryStatus): OrderStatus | null {
  const map: Partial<Record<DeliveryStatus, OrderStatus>> = {
    [DELIVERY_STATUSES.PENDING_ASSIGNMENT]: ORDER_STATUSES.READY_FOR_PICKUP,
    [DELIVERY_STATUSES.OFFERED]: ORDER_STATUSES.READY_FOR_PICKUP,
    [DELIVERY_STATUSES.ASSIGNED]: ORDER_STATUSES.RIDER_ASSIGNED,
    [DELIVERY_STATUSES.ACCEPTED]: ORDER_STATUSES.RIDER_ACCEPTED,
    [DELIVERY_STATUSES.RIDER_ARRIVED]: ORDER_STATUSES.RIDER_ACCEPTED,
    [DELIVERY_STATUSES.COLLECTED]: ORDER_STATUSES.COLLECTED,
    [DELIVERY_STATUSES.OUT_FOR_DELIVERY]: ORDER_STATUSES.OUT_FOR_DELIVERY,
    [DELIVERY_STATUSES.DELIVERED]: ORDER_STATUSES.DELIVERED,
    [DELIVERY_STATUSES.FAILED]: ORDER_STATUSES.DELIVERY_FAILED,
    [DELIVERY_STATUSES.CANCELLED]: ORDER_STATUSES.CANCELLED,
  };
  return map[status] ?? null;
}

async function syncOrderFromDelivery(delivery: DeliveryDocument, actor: { id?: string | null; role?: string | null }, note?: string | null) {
  const nextStatus = orderStatusForDeliveryStatus(delivery.status);
  if (!nextStatus) return;
  const order = await OrderModel.findById(delivery.orderId);
  if (!order) return;
  if (order.orderStatus === nextStatus) return;
  // Only allow sync where it makes sense; do not downgrade completed/cancelled improperly
  if ([ORDER_STATUSES.COMPLETED, ORDER_STATUSES.CANCELLED].includes(order.orderStatus as any) && nextStatus !== ORDER_STATUSES.CANCELLED) return;
  order.orderStatus = nextStatus;
  order.statusHistory.push({
    status: nextStatus,
    note: note ?? `Delivery status: ${delivery.status}`,
    actorRole: actor.role ?? "SYSTEM",
    actorId: actor.id ? (actor.id as any) : null,
    createdAt: new Date(),
  } as any);
  await order.save();
  emitToOrder(order.reference, "order:updated", { reference: order.reference, orderStatus: order.orderStatus });
  emitToAdmins("delivery:updated", { orderReference: order.reference, deliveryStatus: delivery.status, orderStatus: order.orderStatus });
}

export async function ensureDeliveryForOrder(orderId: string, actor: { id?: string | null; role?: string | null } = {}) {
  const order = await OrderModel.findById(orderId);
  if (!order) throw notFound("Order not found");
  if (order.fulfilmentType !== FULFILMENT_TYPES.DELIVERY) return null;
  if (order.payment.status !== PAYMENT_STATUSES.SUCCESS) return null;
  const existing = await DeliveryModel.findOne({ orderId: order._id });
  if (existing) return existing;
  const settings = await getSettings();
  const pickupAddress = settings?.contact?.address || settings?.cafeInfo?.name || "Bijou Caffe";
  const dropoff = order.delivery ? {
    address: [order.delivery.address, order.delivery.area, order.delivery.city, order.delivery.region].filter(Boolean).join(", "),
    lat: order.delivery.mapLocation?.lat ?? null,
    lng: order.delivery.mapLocation?.lng ?? null,
  } : null;
  const delivery = await DeliveryModel.create({
    orderId: order._id,
    orderReference: order.reference,
    status: DELIVERY_STATUSES.PENDING_ASSIGNMENT,
    pickupLocation: { address: pickupAddress, lat: null, lng: null },
    dropoffLocation: dropoff,
    statusHistory: [deliveryHistory(DELIVERY_STATUSES.PENDING_ASSIGNMENT, actor, "Delivery queued for dispatch")],
  });
  emitToAdmins("delivery:created", { delivery: mapDelivery(delivery) });
  await emitOrderNotification("READY_FOR_PICKUP", { orderReference: order.reference, userId: order.userId?.toString() ?? null, phone: order.customer.phone, email: order.customer.email });
  void autoAssignIfEnabled(delivery._id.toString(), actor).catch(() => {});
  return delivery;
}

async function getRiderWorkloadMap() {
  const activeStatuses = [DELIVERY_STATUSES.ASSIGNED, DELIVERY_STATUSES.ACCEPTED, DELIVERY_STATUSES.RIDER_ARRIVED, DELIVERY_STATUSES.COLLECTED, DELIVERY_STATUSES.OUT_FOR_DELIVERY];
  const rows = await DeliveryModel.aggregate([{ $match: { status: { $in: activeStatuses }, riderId: { $ne: null } } }, { $group: { _id: "$riderId", count: { $sum: 1 } } }]);
  const map = new Map<string, number>();
  for (const r of rows) map.set(String(r._id), r.count);
  return map;
}

async function pickBestRider() {
  const riders = await RiderModel.find({
    approvalStatus: "APPROVED",
    accountStatus: ACCOUNT_STATUSES.ACTIVE,
    availability: RIDER_AVAILABILITY.AVAILABLE,
  }).lean();
  if (!riders.length) return null;
  const workload = await getRiderWorkloadMap();
  const scored = riders.map((r: any) => ({
    rider: r,
    workload: workload.get(String(r._id)) ?? 0,
    hasLocation: !!r.currentLocation?.lat,
  }));
  scored.sort((a, b) => a.workload - b.workload || (a.hasLocation === b.hasLocation ? 0 : a.hasLocation ? -1 : 1));
  // avoid assigning riders with conflicting active delivery? allow 1 active by default for simplicity
  const eligible = scored.filter((s) => s.workload < 1);
  return (eligible[0] ?? scored[0])?.rider ?? null;
}

export async function autoAssignIfEnabled(deliveryId: string, actor: { id?: string | null; role?: string | null } = {}) {
  const settings = await getSettings();
  const auto = (settings as any)?.dispatch?.autoAssignEnabled ?? (settings as any)?.dispatch?.autoAssign ?? true;
  if (!auto) return null;
  return autoAssignDelivery(deliveryId, actor);
}

export async function autoAssignDelivery(deliveryId: string, actor: { id?: string | null; role?: string | null } = {}) {
  const delivery = await DeliveryModel.findById(deliveryId);
  if (!delivery) throw notFound("Delivery not found");
  if (![DELIVERY_STATUSES.PENDING_ASSIGNMENT, DELIVERY_STATUSES.OFFERED, DELIVERY_STATUSES.CANCELLED, DELIVERY_STATUSES.FAILED].includes(delivery.status as any)) {
    // allow reassign from failed/cancelled? only failed handled explicitly
  }
  if ([DELIVERY_STATUSES.DELIVERED, DELIVERY_STATUSES.CANCELLED].includes(delivery.status as any)) throw conflict("Delivery cannot be auto-assigned in current state");
  const rider = await pickBestRider();
  if (!rider) {
    await emitOrderNotification("NO_RIDER_AVAILABLE", { orderReference: delivery.orderReference });
    emitToAdmins("delivery:no_rider", { orderReference: delivery.orderReference, deliveryId: String(delivery._id) });
    return { assigned: false, reason: "NO_RIDER_AVAILABLE" };
  }
  return assignDeliveryToRider(String(delivery._id), String((rider as any)._id), actor, true);
}

export async function assignDeliveryToRider(deliveryId: string, riderId: string, actor: { id?: string | null; role?: string | null }, automatic = false) {
  const delivery = await DeliveryModel.findById(deliveryId);
  if (!delivery) throw notFound("Delivery not found");
  if ([DELIVERY_STATUSES.DELIVERED, DELIVERY_STATUSES.CANCELLED].includes(delivery.status as any)) throw conflict("Delivery cannot be assigned in current state");
  const rider = await RiderModel.findById(riderId);
  if (!rider) throw notFound("Rider not found");
  if (rider.approvalStatus !== "APPROVED" || rider.accountStatus !== ACCOUNT_STATUSES.ACTIVE) throw conflict("Rider is not eligible for assignment");
  if (![RIDER_AVAILABILITY.AVAILABLE, RIDER_AVAILABILITY.BUSY].includes(rider.availability as any)) throw conflict("Rider is not available");
  // atomic guard: ensure rider has no conflicting active assignment? simple check
  const activeConflict = await DeliveryModel.findOne({ riderId: rider._id, status: { $in: [DELIVERY_STATUSES.ASSIGNED, DELIVERY_STATUSES.ACCEPTED, DELIVERY_STATUSES.RIDER_ARRIVED, DELIVERY_STATUSES.COLLECTED, DELIVERY_STATUSES.OUT_FOR_DELIVERY] }, _id: { $ne: delivery._id } });
  if (activeConflict) throw conflict("Rider already has an active delivery");

  delivery.riderId = rider._id as any;
  delivery.riderUserId = rider.userId as any;
  delivery.status = DELIVERY_STATUSES.ASSIGNED;
  delivery.assignedAt = new Date();
  delivery.assignedBy = actor.id ? (toObjId(actor.id) as any) : null;
  delivery.offeredAt = new Date();
  const settings = await getSettings();
  const timeoutMs = (((settings as any)?.dispatch?.offerExpirySeconds ?? 120) * 1000) || DEFAULT_ASSIGNMENT_TIMEOUT_MS;
  delivery.assignmentExpiresAt = new Date(Date.now() + timeoutMs);
  delivery.rejectedAt = null;
  delivery.rejectionReason = null;
  delivery.statusHistory.push(deliveryHistory(DELIVERY_STATUSES.ASSIGNED, actor, automatic ? "Auto-assigned to rider" : "Assigned to rider"));
  await delivery.save();

  await syncOrderFromDelivery(delivery, actor, "Rider assigned");
  await emitOrderNotification("RIDER_ASSIGNED", { orderReference: delivery.orderReference });
  await notifyUser({
    userId: String(rider.userId),
    type: "DELIVERY_ASSIGNMENT",
    title: "New delivery assignment",
    message: `Order ${delivery.orderReference} has been assigned to you.`,
    orderReference: delivery.orderReference,
    orderId: String((delivery as any).orderId),
    actionUrl: "/rider/deliveries",
    dedupeDiscriminator: `delivery-assigned:${String(delivery._id)}:${String(rider.userId)}`,
    pushTag: `bijou-delivery-assigned-${String(delivery._id)}`,
  });
  emitToRiderUser(String(rider.userId), "delivery:assigned", { delivery: mapDelivery(delivery) });
  emitToAdmins("delivery:updated", { delivery: mapDelivery(delivery) });
  emitToOrder(delivery.orderReference, "delivery:updated", { delivery: mapDelivery(delivery) });
  return { assigned: true, delivery: mapDelivery(delivery) };
}

export async function unassignDelivery(deliveryId: string, actor: { id?: string | null; role?: string | null }, reason?: string) {
  const delivery = await DeliveryModel.findById(deliveryId);
  if (!delivery) throw notFound("Delivery not found");
  if ([DELIVERY_STATUSES.DELIVERED, DELIVERY_STATUSES.CANCELLED, DELIVERY_STATUSES.COLLECTED, DELIVERY_STATUSES.OUT_FOR_DELIVERY].includes(delivery.status as any)) {
    throw conflict("Delivery cannot be unassigned in current state");
  }
  const previousRiderUserId = delivery.riderUserId ? String(delivery.riderUserId) : null;
  delivery.riderId = null;
  delivery.riderUserId = null;
  delivery.status = DELIVERY_STATUSES.PENDING_ASSIGNMENT;
  delivery.assignedAt = null;
  delivery.assignmentExpiresAt = null;
  delivery.statusHistory.push(deliveryHistory(DELIVERY_STATUSES.PENDING_ASSIGNMENT, actor, reason || "Delivery unassigned"));
  await delivery.save();
  await syncOrderFromDelivery(delivery, actor, reason || "Delivery unassigned");
  if (previousRiderUserId) {
    await notifyUser({
      userId: previousRiderUserId,
      type: "DELIVERY_ASSIGNMENT",
      title: "Delivery unassigned",
      message: `Order ${delivery.orderReference} was unassigned from you.${reason ? ` ${reason}` : ""}`,
      orderReference: delivery.orderReference,
      orderId: String((delivery as any).orderId),
      actionUrl: "/rider/deliveries",
      dedupeDiscriminator: `delivery-unassigned:${String(delivery._id)}:${previousRiderUserId}:${Date.now()}`,
      pushTag: `bijou-delivery-unassigned-${String(delivery._id)}`,
    }).catch(() => {});
  }
  emitToAdmins("delivery:updated", { delivery: mapDelivery(delivery) });
  emitToOrder(delivery.orderReference, "delivery:updated", { delivery: mapDelivery(delivery) });
  return { delivery: mapDelivery(delivery) };
}

export async function riderAcceptDelivery(deliveryId: string, riderUserId: string) {
  const rider = await RiderModel.findOne({ userId: riderUserId });
  if (!rider) throw notFound("Rider profile not found");
  const delivery = await DeliveryModel.findById(deliveryId);
  if (!delivery) throw notFound("Delivery not found");
  if (String(delivery.riderId) !== String(rider._id)) throw forbidden("Delivery not assigned to this rider");
  if (delivery.status !== DELIVERY_STATUSES.ASSIGNED) throw conflict("Delivery cannot be accepted in current state");
  delivery.status = DELIVERY_STATUSES.ACCEPTED;
  delivery.acceptedAt = new Date();
  delivery.assignmentExpiresAt = null;
  delivery.statusHistory.push(deliveryHistory(DELIVERY_STATUSES.ACCEPTED, { id: riderUserId, role: ROLES.RIDER }, "Rider accepted delivery"));
  await delivery.save();
  await syncOrderFromDelivery(delivery, { id: riderUserId, role: ROLES.RIDER }, "Rider accepted");
  await emitOrderNotification("RIDER_ACCEPTED", { orderReference: delivery.orderReference });
  emitToAdmins("delivery:updated", { delivery: mapDelivery(delivery) });
  emitToOrder(delivery.orderReference, "delivery:updated", { delivery: mapDelivery(delivery) });
  return { delivery: mapDelivery(delivery) };
}

export async function riderRejectDelivery(deliveryId: string, riderUserId: string, reason?: string) {
  const rider = await RiderModel.findOne({ userId: riderUserId });
  if (!rider) throw notFound("Rider profile not found");
  const delivery = await DeliveryModel.findById(deliveryId);
  if (!delivery) throw notFound("Delivery not found");
  if (String(delivery.riderId) !== String(rider._id)) throw forbidden("Delivery not assigned to this rider");
  if (![DELIVERY_STATUSES.ASSIGNED, DELIVERY_STATUSES.OFFERED].includes(delivery.status as any)) throw conflict("Delivery cannot be rejected in current state");
  delivery.status = DELIVERY_STATUSES.PENDING_ASSIGNMENT;
  delivery.rejectedAt = new Date();
  delivery.rejectionReason = reason || null;
  delivery.riderId = null;
  delivery.riderUserId = null;
  delivery.assignmentExpiresAt = null;
  delivery.statusHistory.push(deliveryHistory(DELIVERY_STATUSES.PENDING_ASSIGNMENT, { id: riderUserId, role: ROLES.RIDER }, reason ? `Rider rejected: ${reason}` : "Rider rejected delivery"));
  await delivery.save();
  await syncOrderFromDelivery(delivery, { id: riderUserId, role: ROLES.RIDER }, "Rider rejected assignment");
  await emitOrderNotification("RIDER_REJECTED", { orderReference: delivery.orderReference });
  emitToAdmins("delivery:updated", { delivery: mapDelivery(delivery) });
  emitToOrder(delivery.orderReference, "delivery:updated", { delivery: mapDelivery(delivery) });
  void autoAssignIfEnabled(String(delivery._id), { role: "SYSTEM" }).catch(() => {});
  return { delivery: mapDelivery(delivery) };
}

const RIDER_TRANSITIONS: Record<string, DeliveryStatus[]> = {
  [DELIVERY_STATUSES.ACCEPTED]: [DELIVERY_STATUSES.RIDER_ARRIVED],
  [DELIVERY_STATUSES.RIDER_ARRIVED]: [DELIVERY_STATUSES.COLLECTED],
  [DELIVERY_STATUSES.COLLECTED]: [DELIVERY_STATUSES.OUT_FOR_DELIVERY],
  [DELIVERY_STATUSES.OUT_FOR_DELIVERY]: [DELIVERY_STATUSES.DELIVERED, DELIVERY_STATUSES.FAILED],
};

export async function riderUpdateDeliveryStatus(deliveryId: string, riderUserId: string, nextStatus: DeliveryStatus, payload: any = {}) {
  const rider = await RiderModel.findOne({ userId: riderUserId });
  if (!rider) throw notFound("Rider profile not found");
  const delivery = await DeliveryModel.findById(deliveryId);
  if (!delivery) throw notFound("Delivery not found");
  if (String(delivery.riderId) !== String(rider._id)) throw forbidden("Delivery not assigned to this rider");
  const allowed = RIDER_TRANSITIONS[delivery.status] || [];
  if (!allowed.includes(nextStatus)) throw conflict(`Cannot transition delivery from ${delivery.status} to ${nextStatus}`);

  if (nextStatus === DELIVERY_STATUSES.DELIVERED) {
    const settings = await getSettings();
    const proofReq = (settings as any)?.delivery?.proofRequired || "NONE";
    const proof = payload?.proof || {};
    if (proofReq === "CODE" && !String(proof.code || "").trim()) throw badRequest("Delivery confirmation code is required");
    if (proofReq === "RECIPIENT_NAME" && !String(proof.recipientName || "").trim()) throw badRequest("Recipient name is required");
    if (proofReq === "PHOTO" && !String(proof.photoUrl || "").trim()) throw badRequest("Delivery photo is required");
    delivery.proof = {
      type: proofReq === "NONE" ? (proof.type || null) : proofReq,
      value: proof.code || proof.recipientName || proof.photoUrl || proof.value || null,
      note: payload?.note || null,
      confirmedByRiderId: rider._id as any,
      confirmedAt: new Date(),
    };
    delivery.deliveredAt = new Date();
  }
  if (nextStatus === DELIVERY_STATUSES.FAILED) {
    const reason = String(payload?.reason || "").trim();
    if (!reason) throw badRequest("Failure reason is required");
    delivery.failedAt = new Date();
    delivery.failureReason = reason;
    delivery.deliveryNotes = payload?.note?.trim() || delivery.deliveryNotes;
  }
  if (nextStatus === DELIVERY_STATUSES.RIDER_ARRIVED) delivery.arrivedAt = new Date();
  if (nextStatus === DELIVERY_STATUSES.COLLECTED) delivery.collectedAt = new Date();
  if (nextStatus === DELIVERY_STATUSES.OUT_FOR_DELIVERY) delivery.outForDeliveryAt = new Date();

  delivery.status = nextStatus;
  delivery.statusHistory.push(deliveryHistory(nextStatus, { id: riderUserId, role: ROLES.RIDER }, payload?.note || null));
  await delivery.save();
  await syncOrderFromDelivery(delivery, { id: riderUserId, role: ROLES.RIDER }, payload?.note || null);

  if (nextStatus === DELIVERY_STATUSES.DELIVERED) await emitOrderNotification("ORDER_DELIVERED", { orderReference: delivery.orderReference });
  if (nextStatus === DELIVERY_STATUSES.OUT_FOR_DELIVERY) await emitOrderNotification("OUT_FOR_DELIVERY", { orderReference: delivery.orderReference });
  if (nextStatus === DELIVERY_STATUSES.COLLECTED) await emitOrderNotification("ORDER_COLLECTED", { orderReference: delivery.orderReference });
  if (nextStatus === DELIVERY_STATUSES.FAILED) await emitOrderNotification("DELIVERY_FAILED", { orderReference: delivery.orderReference });

  emitToAdmins("delivery:updated", { delivery: mapDelivery(delivery) });
  emitToOrder(delivery.orderReference, "delivery:updated", { delivery: mapDelivery(delivery) });
  emitToRiderUser(riderUserId, "delivery:updated", { delivery: mapDelivery(delivery) });
  return { delivery: mapDelivery(delivery) };
}

export async function updateRiderLocation(riderUserId: string, lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw badRequest("Invalid coordinates");
  const rider = await RiderModel.findOne({ userId: riderUserId });
  if (!rider) throw notFound("Rider profile not found");
  if (rider.availability === RIDER_AVAILABILITY.OFFLINE) throw conflict("Rider is offline");
  const now = new Date();
  rider.currentLocation = { lat, lng, updatedAt: now } as any;
  await rider.save();
  const active = await DeliveryModel.findOne({
    riderId: rider._id,
    status: { $in: [DELIVERY_STATUSES.ASSIGNED, DELIVERY_STATUSES.ACCEPTED, DELIVERY_STATUSES.RIDER_ARRIVED, DELIVERY_STATUSES.COLLECTED, DELIVERY_STATUSES.OUT_FOR_DELIVERY] },
  });
  if (active) {
    active.riderLocation = { lat, lng, updatedAt: now } as any;
    await active.save();
    emitToOrder(active.orderReference, "delivery:location", { reference: active.orderReference, lat, lng, updatedAt: now.toISOString() });
    emitToAdmins("delivery:location", { reference: active.orderReference, riderUserId, lat, lng, updatedAt: now.toISOString() });
  }
  return { ok: true };
}

function mapDelivery(doc: DeliveryDocument) {
  const d: any = doc.toObject ? doc.toObject() : doc;
  return {
    id: String(d._id),
    orderId: String(d.orderId),
    orderReference: d.orderReference,
    riderId: d.riderId ? String(d.riderId) : null,
    riderUserId: d.riderUserId ? String(d.riderUserId) : null,
    status: d.status,
    assignedAt: d.assignedAt?.toISOString?.() ?? null,
    acceptedAt: d.acceptedAt?.toISOString?.() ?? null,
    arrivedAt: d.arrivedAt?.toISOString?.() ?? null,
    collectedAt: d.collectedAt?.toISOString?.() ?? null,
    outForDeliveryAt: d.outForDeliveryAt?.toISOString?.() ?? null,
    deliveredAt: d.deliveredAt?.toISOString?.() ?? null,
    failedAt: d.failedAt?.toISOString?.() ?? null,
    failureReason: d.failureReason ?? null,
    rejectionReason: d.rejectionReason ?? null,
    cancelledReason: d.cancelledReason ?? null,
    proof: d.proof ?? null,
    pickupLocation: d.pickupLocation ?? null,
    dropoffLocation: d.dropoffLocation ?? null,
    riderLocation: d.riderLocation ? { lat: d.riderLocation.lat, lng: d.riderLocation.lng, updatedAt: new Date(d.riderLocation.updatedAt).toISOString() } : null,
    statusHistory: (d.statusHistory || []).map((h: any) => ({ ...h, createdAt: new Date(h.createdAt).toISOString(), actorId: h.actorId ? String(h.actorId) : null })),
    createdAt: new Date(d.createdAt).toISOString(),
    updatedAt: new Date(d.updatedAt).toISOString(),
  };
}

export async function adminListDeliveries() {
  const deliveries = await DeliveryModel.find().sort({ createdAt: -1 }).limit(200).lean();
  const riderIds = [...new Set(deliveries.map((d: any) => d.riderId).filter(Boolean).map(String))];
  const riders = riderIds.length ? await RiderModel.find({ _id: { $in: riderIds } }).lean() : [];
  const userIds = [...new Set(riders.map((r: any) => String(r.userId)))];
  const users = userIds.length ? await UserModel.find({ _id: { $in: userIds } }).lean() : [];
  const userMap = new Map(users.map((u: any) => [String(u._id), u]));
  const riderMap = new Map(riders.map((r: any) => [String(r._id), { ...r, user: userMap.get(String(r.userId)) || null }]));
  const orderIds = deliveries.map((d: any) => d.orderId);
  const orders = await OrderModel.find({ _id: { $in: orderIds } }).lean();
  const orderMap = new Map(orders.map((o: any) => [String(o._id), o]));
  return {
    deliveries: deliveries.map((d: any) => {
      const rider: any = d.riderId ? riderMap.get(String(d.riderId)) : null;
      const order: any = orderMap.get(String(d.orderId));
      return {
        ...mapDelivery(d as any),
        rider: rider ? { id: String(rider._id), fullName: rider.user?.fullName || null, phone: rider.user?.phone || null, availability: rider.availability, currentLocation: rider.currentLocation } : null,
        order: order ? { reference: order.reference, orderStatus: order.orderStatus, paymentStatus: order.payment?.status, totalPesewas: order.totalPesewas, customer: order.customer, fulfilmentType: order.fulfilmentType, delivery: order.delivery, items: order.items } : null,
      };
    }),
  };
}

export async function getDeliveryByReference(reference: string) {
  const delivery = await DeliveryModel.findOne({ orderReference: reference });
  if (!delivery) return null;
  return mapDelivery(delivery);
}

export async function getRiderDeliveries(riderUserId: string) {
  const rider = await RiderModel.findOne({ userId: riderUserId });
  if (!rider) throw notFound("Rider profile not found");
  const deliveries = await DeliveryModel.find({ riderId: rider._id }).sort({ createdAt: -1 }).limit(100).lean();
  const orderIds = deliveries.map((d: any) => d.orderId);
  const orders = await OrderModel.find({ _id: { $in: orderIds } }).lean();
  const orderMap = new Map(orders.map((o: any) => [String(o._id), o]));
  return { deliveries: deliveries.map((d: any) => ({ ...mapDelivery(d as any), order: orderMap.get(String(d.orderId)) || null })) };
}

export async function getDeliveryTrackingForOrder(reference: string) {
  const delivery = await DeliveryModel.findOne({ orderReference: reference }).lean();
  if (!delivery) return { rider: null, deliveryTracking: null };
  let riderInfo: any = null;
  if (delivery.riderId) {
    const rider = await RiderModel.findById(delivery.riderId).lean();
    const user = rider ? await UserModel.findById((rider as any).userId).lean() : null;
    riderInfo = user ? {
      fullName: (user as any).fullName,
      profilePhoto: (rider as any).profilePhoto ?? null,
      phone: (user as any).phone ?? null,
      currentLocation: (delivery as any).riderLocation ? { lat: (delivery as any).riderLocation.lat, lng: (delivery as any).riderLocation.lng, updatedAt: new Date((delivery as any).riderLocation.updatedAt).toISOString() } : ((rider as any).currentLocation ? { lat: (rider as any).currentLocation.lat, lng: (rider as any).currentLocation.lng, updatedAt: new Date((rider as any).currentLocation.updatedAt).toISOString() } : null),
    } : null;
  }
  return {
    rider: riderInfo,
    deliveryTracking: {
      status: (delivery as any).status,
      assignedAt: (delivery as any).assignedAt?.toISOString?.() ?? null,
      acceptedAt: (delivery as any).acceptedAt?.toISOString?.() ?? null,
      arrivedAt: (delivery as any).arrivedAt?.toISOString?.() ?? null,
      collectedAt: (delivery as any).collectedAt?.toISOString?.() ?? null,
      outForDeliveryAt: (delivery as any).outForDeliveryAt?.toISOString?.() ?? null,
      deliveredAt: (delivery as any).deliveredAt?.toISOString?.() ?? null,
      failedAt: (delivery as any).failedAt?.toISOString?.() ?? null,
      failureReason: (delivery as any).failureReason ?? null,
      estimatedArrivalAt: null,
    },
  };
}export async function processExpiredAssignments() {
  const now = new Date();
  const expired = await DeliveryModel.find({ status: DELIVERY_STATUSES.ASSIGNED, assignmentExpiresAt: { $ne: null, $lte: now } }).limit(50);
  for (const d of expired) {
    d.status = DELIVERY_STATUSES.PENDING_ASSIGNMENT;
    d.riderId = null;
    d.riderUserId = null;
    d.assignmentExpiresAt = null;
    d.statusHistory.push(deliveryHistory(DELIVERY_STATUSES.PENDING_ASSIGNMENT, { role: "SYSTEM" }, "Assignment expired - requeued"));
    await d.save();
    await syncOrderFromDelivery(d, { role: "SYSTEM" }, "Assignment expired");
    emitToAdmins("delivery:updated", { delivery: mapDelivery(d) });
    void autoAssignIfEnabled(String(d._id), { role: "SYSTEM" }).catch(() => {});
  }
  return { processed: expired.length };
}

export async function adminDispatchBoard(query: any) {
  await processExpiredAssignments().catch(() => {});
  const filter: any = {};
  if (query.status) filter.status = query.status;
  if (query.riderId) filter.$or = [{ riderId: query.riderId }, { riderUserId: query.riderId }];
  if (query.from || query.to) { filter.createdAt = {}; if (query.from) filter.createdAt.$gte = new Date(query.from); if (query.to) filter.createdAt.$lte = new Date(query.to); }
  if (query.assignmentStatus === "UNASSIGNED") filter.riderId = null;
  if (query.assignmentStatus === "ASSIGNED") filter.riderId = { $ne: null };

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const skip = (page - 1) * limit;

  // search by order reference / customer phone - need order lookup
  if (query.search) {
    const q = String(query.search).trim();
    const orders = await OrderModel.find({ $or: [{ reference: { $regex: q, $options: "i" } }, { "customer.phone": { $regex: q, $options: "i" } }, { "customer.fullName": { $regex: q, $options: "i" } }] }).select("_id").lean();
    filter.orderId = { $in: orders.map((o: any) => o._id) };
  }

  const [deliveries, total, statusAgg, todayAgg, riderAgg] = await Promise.all([
    DeliveryModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    DeliveryModel.countDocuments(filter),
    DeliveryModel.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    (async () => { const start = new Date(); start.setHours(0,0,0,0); const end = new Date(); end.setHours(23,59,59,999); return DeliveryModel.aggregate([{ $match: { updatedAt: { $gte: start, $lte: end } } }, { $group: { _id: "$status", count: { $sum: 1 } } }]); })(),
    RiderModel.aggregate([{ $group: { _id: "$availability", count: { $sum: 1 } } }]),
  ]);

  const riderIds = [...new Set(deliveries.map((d: any) => d.riderId).filter(Boolean).map(String))];
  const riders = riderIds.length ? await RiderModel.find({ _id: { $in: riderIds } }).lean() : [];
  const userIds = [...new Set(riders.map((r: any) => String(r.userId)))];
  const users = userIds.length ? await UserModel.find({ _id: { $in: userIds } }).lean() : [];
  const userMap = new Map(users.map((u: any) => [String(u._id), u]));
  const riderMap = new Map(riders.map((r: any) => [String(r._id), { ...r, user: userMap.get(String(r.userId)) || null }]));
  const orderIds = deliveries.map((d: any) => d.orderId);
  const orders = await OrderModel.find({ _id: { $in: orderIds } }).lean();
  const orderMap = new Map(orders.map((o: any) => [String(o._id), o]));

  const counts = new Map(statusAgg.map((r: any) => [r._id, r.count]));
  const todayCounts = new Map(todayAgg.map((r: any) => [r._id, r.count]));
  const riderCounts = new Map(riderAgg.map((r: any) => [r._id, r.count]));
  const activeStatuses = [DELIVERY_STATUSES.ASSIGNED, DELIVERY_STATUSES.ACCEPTED, DELIVERY_STATUSES.RIDER_ARRIVED, DELIVERY_STATUSES.COLLECTED, DELIVERY_STATUSES.OUT_FOR_DELIVERY];

  return {
    deliveries: deliveries.map((d: any) => {
      const rider: any = d.riderId ? riderMap.get(String(d.riderId)) : null;
      const order: any = orderMap.get(String(d.orderId));
      return {
        ...mapDelivery(d as any),
        rider: rider ? { id: String(rider._id), fullName: rider.user?.fullName || null, phone: rider.user?.phone || null, availability: rider.availability } : null,
        order: order ? { reference: order.reference, orderStatus: order.orderStatus, paymentStatus: order.payment?.status, totalPesewas: order.totalPesewas, customer: order.customer, fulfilmentType: order.fulfilmentType, delivery: order.delivery } : null,
      };
    }),
    total, page, limit,
    stats: {
      activeDeliveries: activeStatuses.reduce((s, k) => s + (counts.get(k) || 0), 0),
      unassignedOrders: counts.get(DELIVERY_STATUSES.PENDING_ASSIGNMENT) || 0,
      availableRiders: riderCounts.get(RIDER_AVAILABILITY.AVAILABLE) || 0,
      busyRiders: riderCounts.get(RIDER_AVAILABILITY.BUSY) || 0,
      completedToday: todayCounts.get(DELIVERY_STATUSES.DELIVERED) || 0,
      failedToday: todayCounts.get(DELIVERY_STATUSES.FAILED) || 0,
    },
  };
}

export async function adminGetDelivery(id: string) {
  const d = await DeliveryModel.findById(id).lean();
  if (!d) throw notFound("Delivery not found");
  const rider = d.riderId ? await RiderModel.findById(d.riderId).lean() : null;
  const riderUser = rider ? await UserModel.findById((rider as any).userId).lean() : null;
  const order = await OrderModel.findById(d.orderId).lean();
  return {
    delivery: {
      ...mapDelivery(d as any),
      rider: rider ? { id: String((rider as any)._id), fullName: (riderUser as any)?.fullName || null, phone: (riderUser as any)?.phone || null, availability: (rider as any).availability, userId: String((rider as any).userId) } : null,
      order: order || null,
    },
  };
}

export async function adminInterveneDelivery(id: string, action: string, actor: { id: string; role: string }, payload: any = {}) {
  const delivery = await DeliveryModel.findById(id);
  if (!delivery) throw notFound("Delivery not found");
  const reason = String(payload.reason || "").trim();
  if (["cancel","fail","requeue","unassign","reassign"].includes(action) && !reason && action !== "reassign") {
    // reassign may have reason optional, but better require
  }
  if (["cancel","fail","requeue"].includes(action) && !reason) throw badRequest("Reason is required");

  if (action === "cancel") {
    if ([DELIVERY_STATUSES.DELIVERED, DELIVERY_STATUSES.CANCELLED].includes(delivery.status as any)) throw conflict("Delivery cannot be cancelled");
    delivery.status = DELIVERY_STATUSES.CANCELLED;
    delivery.cancelledReason = reason;
    delivery.statusHistory.push(deliveryHistory(DELIVERY_STATUSES.CANCELLED, actor, reason));
    await delivery.save();
    await syncOrderFromDelivery(delivery, actor, reason);
  } else if (action === "fail") {
    if ([DELIVERY_STATUSES.DELIVERED, DELIVERY_STATUSES.CANCELLED].includes(delivery.status as any)) throw conflict("Delivery cannot be failed");
    delivery.status = DELIVERY_STATUSES.FAILED;
    delivery.failedAt = new Date();
    delivery.failureReason = reason;
    delivery.statusHistory.push(deliveryHistory(DELIVERY_STATUSES.FAILED, actor, reason));
    await delivery.save();
    await syncOrderFromDelivery(delivery, actor, reason);
  } else if (action === "requeue") {
    if ([DELIVERY_STATUSES.DELIVERED, DELIVERY_STATUSES.CANCELLED].includes(delivery.status as any)) throw conflict("Delivery cannot be requeued");
    delivery.status = DELIVERY_STATUSES.PENDING_ASSIGNMENT;
    delivery.riderId = null; delivery.riderUserId = null; delivery.assignmentExpiresAt = null;
    delivery.statusHistory.push(deliveryHistory(DELIVERY_STATUSES.PENDING_ASSIGNMENT, actor, reason));
    await delivery.save();
    await syncOrderFromDelivery(delivery, actor, reason);
    void autoAssignIfEnabled(String(delivery._id), actor).catch(() => {});
  } else if (action === "reassign") {
    const riderId = String(payload.riderId || "");
    if (!riderId) throw badRequest("riderId is required");
    if (!reason) throw badRequest("Reason is required");
    if ([DELIVERY_STATUSES.DELIVERED, DELIVERY_STATUSES.CANCELLED].includes(delivery.status as any)) throw conflict("Delivery cannot be reassigned");
    delivery.statusHistory.push(deliveryHistory(delivery.status, actor, `Reassignment requested: ${reason}`));
    await delivery.save();
    return assignDeliveryToRider(String(delivery._id), riderId, actor, false);
  } else {
    throw badRequest("Unsupported intervention action");
  }

  emitToAdmins("delivery:updated", { delivery: mapDelivery(delivery) });
  emitToOrder(delivery.orderReference, "delivery:updated", { delivery: mapDelivery(delivery) });
  return { delivery: mapDelivery(delivery) };
}
