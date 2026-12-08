import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import crypto from "node:crypto";
import type { Express } from "express";
import { ACCOUNT_STATUSES, ROLES } from "@bijou/shared";

let app: Express;
let OrderModel: any;
let UserModel: any;
let AdminUserModel: any;
let hashPassword: (p: string) => Promise<string>;

const SECRET = "sk_test_123";

beforeAll(async () => {
  process.env.PAYSTACK_SECRET_KEY = SECRET;
  process.env.APP_BASE_URL = "http://localhost:3000";
  const { resetEnvCache } = await import("../config/env.js");
  resetEnvCache();
  const appMod = await import("../app.js");
  app = appMod.createApp();
  UserModel = (await import("../modules/users/user.model.js")).UserModel;
  AdminUserModel = (await import("../modules/admins/admin-user.model.js")).AdminUserModel;
  OrderModel = (await import("../modules/orders/order.model.js")).OrderModel;
  hashPassword = (await import("../modules/auth/auth.service.js")).hashPassword;
});

afterEach(() => {
  vi.restoreAllMocks();
});

function sign(body: unknown) {
  return crypto.createHmac("sha512", SECRET).update(JSON.stringify(body)).digest("hex");
}

async function createUser(overrides: Record<string, any> = {}) {
  const password = overrides.password ?? "Password123!";
  const passwordHash = await hashPassword(password);
  const user = await UserModel.create({
    fullName: overrides.fullName ?? "Test User",
    email: overrides.email ?? `user-${Date.now()}-${Math.random()}@example.com`,
    phone: overrides.phone ?? "+233200000000",
    passwordHash,
    role: overrides.role ?? ROLES.CUSTOMER,
    accountStatus: overrides.accountStatus ?? ACCOUNT_STATUSES.ACTIVE,
  });
  if (user.role === ROLES.ADMIN) {
    await AdminUserModel.create({ userId: user._id, adminRole: user.role, permissions: ["*"], accountStatus: user.accountStatus });
  }
  return { user, password };
}

function agent() { return request.agent(app); }
async function loginAs(email: string, password: string) {
  const a = agent();
  const res = await a.post("/api/v1/auth/login").send({ email, password });
  expect(res.status).toBe(200);
  return a;
}

async function createPendingOrder(reference = "BIJ-ORDER-1", paymentRef = "BIJ-PAY-1", totalPesewas = 5000) {
  return OrderModel.create({
    reference,
    userId: null,
    customer: { fullName: "Guest", phone: "0500000000", email: "guest@example.com" },
    items: [{
      productId: "000000000000000000000001",
      slug: "item",
      name: "Item",
      image: null,
      quantity: 1,
      unitPricePesewas: totalPesewas,
      basePricePesewas: totalPesewas,
      customizationTotalPesewas: 0,
      lineTotalPesewas: totalPesewas,
      discountPesewas: 0,
      promotionDiscountPesewas: 0,
      finalLineTotalPesewas: totalPesewas,
      modifiers: [],
      notes: null,
    }],
    subtotalPesewas: totalPesewas,
    deliveryFeePesewas: 0,
    discountTotalPesewas: 0,
    discountPesewas: 0,
    totalPesewas,
    currency: "GHS",
    fulfilmentType: "PICKUP",
    delivery: null,
    orderStatus: "PENDING_PAYMENT",
    payment: {
      provider: "PAYSTACK",
      reference: paymentRef,
      status: "PENDING",
      amountPesewas: totalPesewas,
      currency: "GHS",
      method: null,
      channel: null,
      paystackTransactionId: null,
      authorizationUrl: "https://paystack.test/checkout",
      accessCode: "access",
      attempts: [{
        provider: "PAYSTACK",
        reference: paymentRef,
        status: "PENDING",
        amountPesewas: totalPesewas,
        currency: "GHS",
        method: null,
        channel: null,
        paystackTransactionId: null,
        authorizationUrl: "https://paystack.test/checkout",
        accessCode: "access",
        initializedAt: new Date(),
        verifiedAt: null,
        paidAt: null,
        failureReason: null,
      }],
      refunds: [],
      metadata: {},
      paidAt: null,
      lastVerifiedAt: null,
    },
    notes: null,
    statusHistory: [{ status: "PENDING_PAYMENT", note: "created", actorRole: "CUSTOMER", createdAt: new Date() }],
  });
}

function mockPaystackVerify(status: string, amount: number, reference: string) {
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true,
    json: async () => ({ status: true, data: { status, reference, amount, currency: "GHS", paid_at: "2026-12-08T00:00:00Z", channel: "card", id: 12345, customer: { email: "guest@example.com" }, authorization: { channel: "card" } } }),
  })) as any);
}

describe("Paystack payments", () => {
  it("processes valid webhook and is idempotent", async () => {
    await createPendingOrder();
    mockPaystackVerify("success", 5000, "BIJ-PAY-1");
    const payload = { event: "charge.success", data: { reference: "BIJ-PAY-1", amount: 5000, currency: "GHS" } };
    const sig = sign(payload);
    const res = await request(app).post("/api/v1/payments/webhook").set("x-paystack-signature", sig).set("Content-Type", "application/json").send(JSON.stringify(payload));
    expect(res.status).toBe(200);
    expect(res.body.received).toBe(true);
    const order = await OrderModel.findOne({ reference: "BIJ-ORDER-1" }).lean();
    expect(order.payment.status).toBe("SUCCESS");
    expect(order.orderStatus).toBe("AWAITING_CONFIRMATION");

    const res2 = await request(app).post("/api/v1/payments/webhook").set("x-paystack-signature", sig).set("Content-Type", "application/json").send(JSON.stringify(payload));
    expect(res2.status).toBe(200);
    const order2 = await OrderModel.findOne({ reference: "BIJ-ORDER-1" }).lean();
    expect(order2.payment.status).toBe("SUCCESS");
    expect(order2.statusHistory.filter((s: any) => s.status === "AWAITING_CONFIRMATION").length).toBe(1);
  });

  it("rejects invalid or missing webhook signature", async () => {
    await createPendingOrder("BIJ-ORDER-2", "BIJ-PAY-2", 5000);
    const payload = { event: "charge.success", data: { reference: "BIJ-PAY-2", amount: 5000 } };
    const bad = await request(app).post("/api/v1/payments/webhook").set("x-paystack-signature", "bad").set("Content-Type", "application/json").send(JSON.stringify(payload));
    expect(bad.status).toBe(400);
    const missing = await request(app).post("/api/v1/payments/webhook").set("Content-Type", "application/json").send(JSON.stringify(payload));
    expect(missing.status).toBe(400);
    const order = await OrderModel.findOne({ reference: "BIJ-ORDER-2" }).lean();
    expect(order.payment.status).toBe("PENDING");
  });

  it("verifies callback and supports callback before webhook", async () => {
    await createPendingOrder("BIJ-ORDER-3", "BIJ-PAY-3", 7000);
    mockPaystackVerify("success", 7000, "BIJ-PAY-3");
    const verify = await request(app).get("/api/v1/orders/verify?reference=BIJ-PAY-3");
    expect(verify.status).toBe(200);
    expect(verify.body.data.verified).toBe(true);
    expect(verify.body.data.order.payment.status).toBe("SUCCESS");

    const payload = { event: "charge.success", data: { reference: "BIJ-PAY-3", amount: 7000 } };
    const sig = sign(payload);
    const hook = await request(app).post("/api/v1/payments/webhook").set("x-paystack-signature", sig).set("Content-Type", "application/json").send(JSON.stringify(payload));
    expect(hook.status).toBe(200);
  });

  it("does not mark paid on amount mismatch and ignores unknown reference", async () => {
    await createPendingOrder("BIJ-ORDER-4", "BIJ-PAY-4", 5000);
    mockPaystackVerify("success", 1000, "BIJ-PAY-4"); // wrong amount
    const payload = { event: "charge.success", data: { reference: "BIJ-PAY-4", amount: 1000 } };
    const sig = sign(payload);
    const res = await request(app).post("/api/v1/payments/webhook").set("x-paystack-signature", sig).set("Content-Type", "application/json").send(JSON.stringify(payload));
    expect(res.status).toBe(200);
    const order = await OrderModel.findOne({ reference: "BIJ-ORDER-4" }).lean();
    expect(order.payment.status).toBe("PENDING");

    mockPaystackVerify("success", 5000, "BIJ-PAY-UNKNOWN");
    const payload2 = { event: "charge.success", data: { reference: "BIJ-PAY-UNKNOWN", amount: 5000 } };
    const sig2 = sign(payload2);
    const res2 = await request(app).post("/api/v1/payments/webhook").set("x-paystack-signature", sig2).set("Content-Type", "application/json").send(JSON.stringify(payload2));
    expect(res2.status).toBe(200);
  });
});
