import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { ACCOUNT_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES, ROLES } from "@bijou/shared";

let app: Express;
let UserModel: any; let RiderModel: any; let AdminUserModel: any; let OrderModel: any; let DeliveryModel: any; let hashPassword: any;

beforeAll(async () => {
  app = (await import("../app.js")).createApp();
  UserModel = (await import("../modules/users/user.model.js")).UserModel;
  RiderModel = (await import("../modules/riders/rider.model.js")).RiderModel;
  AdminUserModel = (await import("../modules/admins/admin-user.model.js")).AdminUserModel;
  OrderModel = (await import("../modules/orders/order.model.js")).OrderModel;
  DeliveryModel = (await import("../modules/deliveries/delivery.model.js")).DeliveryModel;
  hashPassword = (await import("../modules/auth/auth.service.js")).hashPassword;
});

async function createUser(overrides: Record<string, any> = {}) {
  const password = overrides.password ?? "Password123!";
  const passwordHash = await hashPassword(password);
  const user = await UserModel.create({
    fullName: overrides.fullName ?? "User",
    email: overrides.email ?? `u-${Date.now()}-${Math.random()}@example.com`,
    phone: overrides.phone ?? "+233200000001",
    passwordHash,
    role: overrides.role ?? ROLES.CUSTOMER,
    accountStatus: overrides.accountStatus ?? ACCOUNT_STATUSES.ACTIVE,
  });
  if ([ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF].includes(user.role)) {
    await AdminUserModel.create({ userId: user._id, adminRole: user.role, permissions: user.role === ROLES.ADMIN ? ["*"] : [], accountStatus: user.accountStatus });
  }
  if (user.role === ROLES.RIDER) {
    await RiderModel.create({
      userId: user._id,
      vehicleType: "Bike",
      availability: overrides.availability ?? "AVAILABLE",
      accountStatus: user.accountStatus,
      approvalStatus: overrides.approvalStatus ?? "APPROVED",
    });
  }
  return { user, password };
}

async function loginAgent(email: string, password: string) {
  const a = request.agent(app);
  const res = await a.post("/api/v1/auth/login").send({ email, password });
  expect(res.status).toBe(200);
  return a;
}

async function createDeliveryOrder() {
  const order = await OrderModel.create({
    reference: `BIJ-TEST-${Date.now()}-${Math.floor(Math.random()*1000)}`,
    userId: null,
    customer: { fullName: "Guest Customer", phone: "+233201111111", email: "guest@example.com" },
    fulfilmentType: "DELIVERY",
    delivery: { address: "Accra", region: "Greater Accra", city: "Accra", area: "Osu", landmark: null, instructions: null, mapLocation: null },
    pickup: null,
    items: [{ productId: new (await import("mongoose")).default.Types.ObjectId(), slug: "test", name: "Test Item", image: null, quantity: 1, unitPricePesewas: 1000, basePricePesewas: 1000, customizationTotalPesewas: 0, lineTotalPesewas: 1000, discountPesewas: 0, finalLineTotalPesewas: 1000, selections: [], specialInstructions: null, appliedEventSlug: null }],
    subtotalPesewas: 1000, discountTotalPesewas: 0, deliveryFeePesewas: 0, totalPesewas: 1000, currency: "GHS",
    payment: { provider: "PAYSTACK", method: "card", channel: "card", reference: `PAY-TEST-${Date.now()}-${Math.floor(Math.random()*1000)}`, status: PAYMENT_STATUSES.SUCCESS, amountPesewas: 1000, currency: "GHS", paidAt: new Date(), paystackTransactionId: "1", authorizationUrl: null, accessCode: null, lastVerifiedAt: new Date() },
    orderStatus: ORDER_STATUSES.READY_FOR_PICKUP,
    statusHistory: [{ status: ORDER_STATUSES.READY_FOR_PICKUP, note: "ready", actorRole: "ADMIN", actorId: null, createdAt: new Date() }],
  });
  return order;
}

describe("Phase 6 delivery foundation", () => {
  it("allows admin to create/list deliveries through dispatch endpoints and assign rider", async () => {
    const admin = await createUser({ role: ROLES.ADMIN, email: "admin-delivery@example.com" });
    const rider = await createUser({ role: ROLES.RIDER, email: "rider-delivery@example.com", approvalStatus: "APPROVED", availability: "AVAILABLE" });
    const adminA = await loginAgent(admin.user.email, admin.password);
    const order = await createDeliveryOrder();
    // ensure delivery exists by calling auto-assign endpoint flow via creating delivery directly
    const delivery = await DeliveryModel.create({
      orderId: order._id, orderReference: order.reference, status: "PENDING_ASSIGNMENT",
      pickupLocation: { address: "Bijou", lat: null, lng: null },
      dropoffLocation: { address: "Accra", lat: null, lng: null },
      statusHistory: [{ status: "PENDING_ASSIGNMENT", note: "queued", actorId: null, actorRole: "SYSTEM", createdAt: new Date() }],
    });

    const list = await adminA.get("/api/v1/admin/deliveries");
    expect(list.status).toBe(200);
    expect(list.body.data.deliveries.some((d: any) => d.orderReference === order.reference)).toBe(true);

    const riderDoc = await RiderModel.findOne({ userId: rider.user._id });
    const assign = await adminA.post(`/api/v1/admin/deliveries/${delivery._id}/assign`).send({ riderId: String(riderDoc._id) });
    expect(assign.status).toBe(200);
    expect(assign.body.data.assigned).toBe(true);
  });

  it("prevents rider from accepting another rider's delivery", async () => {
    const rider1 = await createUser({ role: ROLES.RIDER, email: "r1@example.com" });
    const rider2 = await createUser({ role: ROLES.RIDER, email: "r2@example.com" });
    const rider1Doc = await RiderModel.findOne({ userId: rider1.user._id });
    const order = await createDeliveryOrder();
    const delivery = await DeliveryModel.create({
      orderId: order._id, orderReference: order.reference, status: "ASSIGNED", riderId: rider1Doc._id, riderUserId: rider1.user._id,
      assignedAt: new Date(), offeredAt: new Date(),
      statusHistory: [{ status: "ASSIGNED", note: "assigned", actorId: null, actorRole: "ADMIN", createdAt: new Date() }],
    });
    const a2 = await loginAgent(rider2.user.email, rider2.password);
    const res = await a2.post(`/api/v1/rider/deliveries/${delivery._id}/accept`);
    expect(res.status).toBe(403);
  });

  it("rejects invalid rider status transitions", async () => {
    const rider = await createUser({ role: ROLES.RIDER, email: "r3@example.com" });
    const riderDoc = await RiderModel.findOne({ userId: rider.user._id });
    const order = await createDeliveryOrder();
    const delivery = await DeliveryModel.create({
      orderId: order._id, orderReference: order.reference, status: "ACCEPTED", riderId: riderDoc._id, riderUserId: rider.user._id,
      acceptedAt: new Date(), statusHistory: [{ status: "ACCEPTED", note: "accepted", actorId: rider.user._id, actorRole: "RIDER", createdAt: new Date() }],
    });
    const a = await loginAgent(rider.user.email, rider.password);
    const res = await a.patch(`/api/v1/rider/deliveries/${delivery._id}/status`).send({ status: "DELIVERED" });
    expect(res.status).toBe(409);
  });

  it("requires phone verification for guest order tracking", async () => {
    const order = await createDeliveryOrder();
    await DeliveryModel.create({
      orderId: order._id, orderReference: order.reference, status: "PENDING_ASSIGNMENT",
      statusHistory: [{ status: "PENDING_ASSIGNMENT", note: "queued", actorId: null, actorRole: "SYSTEM", createdAt: new Date() }],
    });
    const noPhone = await request(app).get(`/api/v1/orders/tracking/${encodeURIComponent(order.reference)}`);
    expect(noPhone.status).toBe(403);
    const wrongPhone = await request(app).get(`/api/v1/orders/tracking/${encodeURIComponent(order.reference)}?phone=%2B233200000000`);
    expect(wrongPhone.status).toBe(403);
    const ok = await request(app).get(`/api/v1/orders/tracking/${encodeURIComponent(order.reference)}?phone=%2B233201111111`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.tracking.reference).toBe(order.reference);
  });
});