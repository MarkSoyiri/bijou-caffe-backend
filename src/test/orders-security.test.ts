import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { ACCOUNT_STATUSES, ROLES } from "@bijou/shared";

const paystack = {
  initializeTransaction: vi.fn(async (input: any) => ({
    authorizationUrl: "https://paystack.test/auth",
    accessCode: "acc_123",
    reference: input.reference,
  })),
  verifyTransaction: vi.fn(async (reference: string): Promise<any> => ({
    status: "success",
    reference,
    amount: 0,
    currency: "GHS",
    paidAt: new Date().toISOString(),
    channel: "card",
    gatewayResponse: "Successful",
    transactionId: "tx_123",
    customerEmail: "buyer@example.com",
    authorization: { channel: "card" },
    raw: {},
  })),
  verifyWebhookSignature: vi.fn(() => true),
};

vi.mock("../modules/payments/paystack.service.js", () => paystack);

let app: Express;
let UserModel: any;
let AdminUserModel: any;
let CategoryModel: any;
let ProductModel: any;
let BusinessSettingsModel: any;
let hashPassword: (p: string) => Promise<string>;

beforeAll(async () => {
  const appMod = await import("../app.js");
  app = appMod.createApp();
  UserModel = (await import("../modules/users/user.model.js")).UserModel;
  AdminUserModel = (await import("../modules/admins/admin-user.model.js")).AdminUserModel;
  CategoryModel = (await import("../modules/categories/category.model.js")).CategoryModel;
  ProductModel = (await import("../modules/products/product.model.js")).ProductModel;
  BusinessSettingsModel = (await import("../modules/settings/business-settings.model.js")).BusinessSettingsModel;
  hashPassword = (await import("../modules/auth/auth.service.js")).hashPassword;
});

beforeEach(() => {
  vi.clearAllMocks();
});

function agent() {
  return request.agent(app);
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
  if ([ROLES.ADMIN, ROLES.MANAGER, ROLES.KITCHEN_STAFF].includes(user.role)) {
    await AdminUserModel.create({
      userId: user._id,
      adminRole: user.role,
      permissions: user.role === ROLES.ADMIN ? ["*"] : [],
      accountStatus: user.accountStatus,
    });
  }
  return { user, password };
}

async function loginAs(role: string, email: string) {
  const { user, password } = await createUser({ email, role });
  const a = agent();
  const res = await a.post("/api/v1/auth/login").send({ email: user.email, password });
  expect(res.status).toBe(200);
  return { a, user };
}

async function seedMenu() {
  const cat = await CategoryModel.create({
    name: "Main",
    slug: `main-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
    description: null,
    image: null,
    displayOrder: 0,
    isActive: true,
  });
  const product = await ProductModel.create({
    name: "Jollof",
    slug: `jollof-${Date.now()}-${Math.round(Math.random() * 1e6)}`,
    description: "Rice",
    categoryId: cat._id,
    images: [],
    pricePesewas: 5000,
    availability: "AVAILABLE",
    featured: false,
    popular: false,
    signature: false,
    signatureOrder: 0,
    customizationGroups: [],
    preparationNotes: null,
    isArchived: false,
  });
  return { cat, product };
}

function checkoutPayload(productId: string, fulfilmentType: "PICKUP" | "DELIVERY" = "PICKUP") {
  return {
    customer: { fullName: "Test Buyer", phone: "+233201111111", email: "buyer@example.com" },
    fulfilmentType,
    ...(fulfilmentType === "DELIVERY"
      ? { delivery: { address: "13 Adomaa Crescent, Kumasi", region: "Ashanti", city: "Kumasi", area: "Nhyiaeso" } }
      : { pickup: { pickupTime: "ASAP" } }),
    items: [{ productId, quantity: 1, selectedOptionIds: [], specialInstructions: "" }],
  };
}

async function checkoutAndPay(a: any, productId: string) {
  const checkout = await a.post("/api/v1/orders/checkout").send(checkoutPayload(productId));
  expect(checkout.status).toBe(201);
  const order = checkout.body.data.order;
  paystack.verifyTransaction.mockImplementationOnce(async (reference: string) => ({
    status: "success",
    reference,
    amount: order.totalPesewas,
    currency: "GHS",
    paidAt: new Date().toISOString(),
    channel: "card",
    gatewayResponse: "Successful",
    transactionId: "tx_paid",
    customerEmail: "buyer@example.com",
    authorization: { channel: "card" },
    raw: {},
  }));
  const verified = await a.get(`/api/v1/orders/verify?reference=${encodeURIComponent(order.payment.reference)}`);
  expect(verified.status).toBe(200);
  expect(verified.body.data.verified).toBe(true);
  return order;
}

describe("order security and lifecycle", () => {
  it("requires authentication for checkout", async () => {
    const { product } = await seedMenu();
    const res = await request(app).post("/api/v1/orders/checkout").send(checkoutPayload(String(product._id)));
    expect(res.status).toBe(401);
  });

  it("blocks checkout while the cafe is temporarily closed", async () => {
    const { a } = await loginAs(ROLES.CUSTOMER, "closed@example.com");
    const { product } = await seedMenu();
    await BusinessSettingsModel.findOneAndUpdate(
      { key: "default" },
      { $set: { key: "default", "operations.temporaryClosure": true, "operations.closureMessage": "Closed for maintenance" } },
      { upsert: true },
    );
    const res = await a.post("/api/v1/orders/checkout").send(checkoutPayload(String(product._id)));
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain("Closed for maintenance");
  });

  it("blocks delivery when delivery is disabled", async () => {
    const { a } = await loginAs(ROLES.CUSTOMER, "delivery-off@example.com");
    const { product } = await seedMenu();
    await BusinessSettingsModel.findOneAndUpdate(
      { key: "default" },
      { $set: { key: "default", "operations.temporaryClosure": false, "operations.deliveryEnabled": false, "operations.pickupEnabled": true } },
      { upsert: true },
    );
    const delivery = await a.post("/api/v1/orders/checkout").send(checkoutPayload(String(product._id), "DELIVERY"));
    expect(delivery.status).toBe(400);
    const pickup = await a.post("/api/v1/orders/checkout").send(checkoutPayload(String(product._id), "PICKUP"));
    expect(pickup.status).toBe(201);
  });

  it("only exposes customer PII to the authenticated order owner on payment verification", async () => {
    const { a: owner, user } = await loginAs(ROLES.CUSTOMER, "owner@example.com");
    const { a: other } = await loginAs(ROLES.CUSTOMER, "other@example.com");
    const { product } = await seedMenu();
    const res = await owner.post("/api/v1/orders/checkout").send(checkoutPayload(String(product._id)));
    expect(res.status).toBe(201);
    const order = res.body.data.order;
    const mockPaidVerification = () =>
      paystack.verifyTransaction.mockImplementationOnce(async (reference: string) => ({
        status: "success",
        reference,
        amount: order.totalPesewas,
        currency: "GHS",
        paidAt: new Date().toISOString(),
        channel: "card",
        gatewayResponse: "Successful",
        transactionId: "tx_owner",
        customerEmail: "buyer@example.com",
        authorization: { channel: "card" },
        raw: {},
      }));

    mockPaidVerification();
    const anonymous = await request(app).get(`/api/v1/orders/verify?reference=${encodeURIComponent(order.payment.reference)}`);
    expect(anonymous.status).toBe(200);
    expect(anonymous.body.data.order.customer.phone).toBe("");
    expect(anonymous.body.data.order.customer.email).toBeNull();
    expect(anonymous.body.data.order.payment.attempts).toEqual([]);

    mockPaidVerification();
    const stranger = await other.get(`/api/v1/orders/verify?reference=${encodeURIComponent(order.payment.reference)}`);
    expect(stranger.status).toBe(200);
    expect(stranger.body.data.order.customer.phone).toBe("");

    mockPaidVerification();
    const ownerRes = await owner.get(`/api/v1/orders/verify?reference=${encodeURIComponent(order.payment.reference)}`);
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.data.order.customer.phone).toBe("+233201111111");
    expect(ownerRes.body.data.order.userId).toBe(user.id);
  });

  it("enforces order status transitions and role limits", async () => {
    const { a: admin } = await loginAs(ROLES.ADMIN, "status-admin@example.com");
    const { a: kitchen } = await loginAs(ROLES.KITCHEN_STAFF, "status-kitchen@example.com");
    const { a: customer } = await loginAs(ROLES.CUSTOMER, "status-customer@example.com");
    const { product } = await seedMenu();
    const order = await checkoutAndPay(customer, String(product._id));

    const skipped = await admin.patch(`/api/v1/admin/orders/${order.reference}/status`).send({ status: "DELIVERED", note: "skip" });
    expect(skipped.status).toBe(409);

    const confirmed = await admin.patch(`/api/v1/admin/orders/${order.reference}/status`).send({ status: "CONFIRMED", note: "paid" });
    expect(confirmed.status).toBe(200);

    const notPreparing = await admin.patch(`/api/v1/admin/orders/${order.reference}/status`).send({ status: "READY_FOR_COLLECTION" });
    expect(notPreparing.status).toBe(409);

    const kitchenCancel = await kitchen.patch(`/api/v1/admin/orders/${order.reference}/kitchen-status`).send({ status: "CANCELLED", note: "no" });
    expect(kitchenCancel.status).toBe(403);

    const customerCancel = await customer.patch(`/api/v1/admin/orders/${order.reference}/status`).send({ status: "CANCELLED", note: "no" });
    expect(customerCancel.status).toBe(403);

    const preparing = await kitchen.patch(`/api/v1/admin/orders/${order.reference}/kitchen-status`).send({ status: "PREPARING" });
    expect(preparing.status).toBe(200);
  });

  it("rejects an invalid Paystack webhook signature", async () => {
    paystack.verifyWebhookSignature.mockReturnValueOnce(false);
    const res = await request(app)
      .post("/api/v1/payments/webhook/paystack")
      .set("x-paystack-signature", "bad")
      .set("content-type", "application/json")
      .send(JSON.stringify({ event: "charge.success", data: { reference: "PAY-X", amount: 100 } }));
    expect(res.status).toBe(400);
  });
});
