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
    customerEmail: "test@example.com",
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
let PromotionModel: any;
let PromotionRedemptionModel: any;
let OrderModel: any;
let AuditLogModel: any;
let hashPassword: (p: string) => Promise<string>;

beforeAll(async () => {
  const appMod = await import("../app.js");
  app = appMod.createApp();
  UserModel = (await import("../modules/users/user.model.js")).UserModel;
  AdminUserModel = (await import("../modules/admins/admin-user.model.js")).AdminUserModel;
  CategoryModel = (await import("../modules/categories/category.model.js")).CategoryModel;
  ProductModel = (await import("../modules/products/product.model.js")).ProductModel;
  PromotionModel = (await import("../modules/promotions/promotion.model.js")).PromotionModel;
  PromotionRedemptionModel = (await import("../modules/promotions/promotion-redemption.model.js")).PromotionRedemptionModel;
  OrderModel = (await import("../modules/orders/order.model.js")).OrderModel;
  AuditLogModel = (await import("../modules/audit/audit.model.js")).AuditLogModel;
  hashPassword = (await import("../modules/auth/auth.service.js")).hashPassword;
});

beforeEach(() => {
  vi.clearAllMocks();
  paystack.verifyTransaction.mockImplementation(async (reference: string) => ({
    status: "success", reference, amount: 0, currency: "GHS", paidAt: new Date().toISOString(), channel: "card", gatewayResponse: "Successful", transactionId: "tx_123", customerEmail: "test@example.com", authorization: { channel: "card" }, raw: {},
  }));
});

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
    await AdminUserModel.create({ userId: user._id, adminRole: user.role, permissions: user.role === ROLES.ADMIN ? ["*"] : [], accountStatus: user.accountStatus });
  }
  return { user, password };
}

function agent() { return request.agent(app); }
async function loginAs(role: string, email: string) {
  const { user, password } = await createUser({ email, role });
  const a = agent();
  const res = await a.post("/api/v1/auth/login").send({ email: user.email, password });
  expect(res.status).toBe(200);
  return { a, user };
}

async function seedMenu() {
  const cat = await CategoryModel.create({ name: "Main", slug: "main", description: null, image: null, displayOrder: 0, isActive: true });
  const product = await ProductModel.create({
    name: "Jollof", slug: "jollof", description: "Rice", categoryId: cat._id, images: [], pricePesewas: 5000,
    availability: "AVAILABLE", featured: false, popular: false, signature: false, signatureOrder: 0, customizationGroups: [], preparationNotes: null, isArchived: false,
  });
  return { cat, product };
}

function checkoutPayload(productId: string, promoCode?: string) {
  return {
    customer: { fullName: "Test Buyer", phone: "+233201111111", email: "buyer@example.com" },
    fulfilmentType: "PICKUP",
    pickup: { pickupTime: "ASAP" },
    items: [{ productId, quantity: 1, selectedOptionIds: [], specialInstructions: "" }],
    ...(promoCode ? { promoCode } : {}),
  };
}

describe("promotions", () => {
  it("admin can create/list/update and audit logs are written", async () => {
    const { a } = await loginAs(ROLES.ADMIN, "admin-promos@example.com");
    const create = await a.post("/api/v1/admin/promotions").send({
      name: "Launch 10", code: "LAUNCH10", description: "desc", bannerImage: null, discountType: "PERCENTAGE", discountValue: 10,
      maxDiscountPesewas: null, minSubtotalPesewas: 0, scope: "ORDER", eligibleProductIds: [], eligibleCategorySlugs: [], excludedProductIds: [],
      startsAt: null, endsAt: null, maxRedemptions: null, maxRedemptionsPerCustomer: null, newCustomersOnly: false, firstOrderOnly: false,
      fulfilmentType: "ALL", isAutomatic: false, canCombineWithOtherPromotions: false, canCombineWithEventDiscounts: true, status: "ACTIVE",
    });
    expect(create.status).toBe(201);
    const id = create.body.data.promotion.id;
    const list = await a.get("/api/v1/admin/promotions");
    expect(list.status).toBe(200);
    expect(list.body.data.promotions.some((p: any) => p.id === id)).toBe(true);
    const patch = await a.patch(`/api/v1/admin/promotions/${id}`).send({ name: "Launch 15", discountValue: 15 });
    expect(patch.status).toBe(200);
    expect(patch.body.data.promotion.name).toBe("Launch 15");
    const audits = await AuditLogModel.find({ resourceType: "PROMOTION", resourceId: id }).lean();
    expect(audits.length).toBeGreaterThanOrEqual(2);
  });

  it("validates invalid, expired, and min subtotal promos", async () => {
    const { a } = await loginAs(ROLES.ADMIN, "admin-promos2@example.com");
    const { product } = await seedMenu();
    await a.post("/api/v1/admin/promotions").send({ name: "Expired", code: "EXPIRED1", discountType: "FIXED_AMOUNT", discountValue: 1000, status: "ACTIVE", startsAt: null, endsAt: new Date(Date.now() - 3600_000).toISOString(), isAutomatic: false, scope: "ORDER", eligibleProductIds: [], eligibleCategorySlugs: [], excludedProductIds: [], minSubtotalPesewas: 0, newCustomersOnly: false, firstOrderOnly: false, fulfilmentType: "ALL", canCombineWithOtherPromotions: false, canCombineWithEventDiscounts: true });
    await a.post("/api/v1/admin/promotions").send({ name: "Min", code: "MIN100", discountType: "FIXED_AMOUNT", discountValue: 500, status: "ACTIVE", minSubtotalPesewas: 10000, isAutomatic: false, scope: "ORDER", eligibleProductIds: [], eligibleCategorySlugs: [], excludedProductIds: [], newCustomersOnly: false, firstOrderOnly: false, fulfilmentType: "ALL", canCombineWithOtherPromotions: false, canCombineWithEventDiscounts: true });

    const invalid = await request(app).post("/api/v1/promotions/validate").send({ code: "NOPE", items: [{ productId: String(product._id), quantity: 1, selectedOptionIds: [] }], fulfilmentType: "PICKUP" });
    expect(invalid.body.data.valid).toBe(false);
    const expired = await request(app).post("/api/v1/promotions/validate").send({ code: "EXPIRED1", items: [{ productId: String(product._id), quantity: 1, selectedOptionIds: [] }], fulfilmentType: "PICKUP" });
    expect(expired.body.data.valid).toBe(false);
    const min = await request(app).post("/api/v1/promotions/validate").send({ code: "MIN100", items: [{ productId: String(product._id), quantity: 1, selectedOptionIds: [] }], fulfilmentType: "PICKUP" });
    expect(min.body.data.valid).toBe(false);
  });

  it("applies percentage cap and fixed discount in checkout and sends discounted amount to Paystack", async () => {
    const { a } = await loginAs(ROLES.ADMIN, "admin-promos3@example.com");
    const { product } = await seedMenu();
    await a.post("/api/v1/admin/promotions").send({ name: "Percent Cap", code: "CAP10", discountType: "PERCENTAGE", discountValue: 50, maxDiscountPesewas: 1000, status: "ACTIVE", isAutomatic: false, scope: "ORDER", eligibleProductIds: [], eligibleCategorySlugs: [], excludedProductIds: [], minSubtotalPesewas: 0, newCustomersOnly: false, firstOrderOnly: false, fulfilmentType: "ALL", canCombineWithOtherPromotions: false, canCombineWithEventDiscounts: true });

    const res = await request(app).post("/api/v1/orders/checkout").send(checkoutPayload(String(product._id), "CAP10"));
    expect(res.status).toBe(201);
    expect(res.body.data.order.discountTotalPesewas).toBe(1000);
    expect(res.body.data.order.totalPesewas).toBe(4000);
    expect(paystack.initializeTransaction).toHaveBeenCalled();
    expect(paystack.initializeTransaction.mock.calls[0][0].amount).toBe(4000);
  });

  it("enforces product restriction and pickup/delivery restriction", async () => {
    const { a } = await loginAs(ROLES.ADMIN, "admin-promos4@example.com");
    const { cat, product } = await seedMenu();
    const other = await ProductModel.create({ name: "Soup", slug: "soup", description: "", categoryId: cat._id, images: [], pricePesewas: 4000, availability: "AVAILABLE", featured: false, popular: false, signature: false, signatureOrder: 0, customizationGroups: [], preparationNotes: null, isArchived: false });
    await a.post("/api/v1/admin/promotions").send({ name: "Product only", code: "JOLLOF5", discountType: "FIXED_AMOUNT", discountValue: 500, status: "ACTIVE", isAutomatic: false, scope: "PRODUCT", eligibleProductIds: [String(product._id)], eligibleCategorySlugs: [], excludedProductIds: [], minSubtotalPesewas: 0, newCustomersOnly: false, firstOrderOnly: false, fulfilmentType: "ALL", canCombineWithOtherPromotions: false, canCombineWithEventDiscounts: true });
    await a.post("/api/v1/admin/promotions").send({ name: "Pickup only", code: "PICKUP5", discountType: "FIXED_AMOUNT", discountValue: 500, status: "ACTIVE", isAutomatic: false, scope: "ORDER", eligibleProductIds: [], eligibleCategorySlugs: [], excludedProductIds: [], minSubtotalPesewas: 0, newCustomersOnly: false, firstOrderOnly: false, fulfilmentType: "PICKUP", canCombineWithOtherPromotions: false, canCombineWithEventDiscounts: true });

    const wrongProduct = await request(app).post("/api/v1/promotions/validate").send({ code: "JOLLOF5", items: [{ productId: String(other._id), quantity: 1, selectedOptionIds: [] }], fulfilmentType: "PICKUP" });
    expect(wrongProduct.body.data.valid).toBe(false);
    const wrongFulfilment = await request(app).post("/api/v1/promotions/validate").send({ code: "PICKUP5", items: [{ productId: String(product._id), quantity: 1, selectedOptionIds: [] }], fulfilmentType: "DELIVERY" });
    expect(wrongFulfilment.body.data.valid).toBe(false);
  });

  it("enforces per-customer and global redemption limits", async () => {
    const { a } = await loginAs(ROLES.ADMIN, "admin-promos5@example.com");
    const { product } = await seedMenu();
    await a.post("/api/v1/admin/promotions").send({ name: "Limited", code: "LIMIT1", discountType: "FIXED_AMOUNT", discountValue: 500, status: "ACTIVE", isAutomatic: false, scope: "ORDER", eligibleProductIds: [], eligibleCategorySlugs: [], excludedProductIds: [], minSubtotalPesewas: 0, newCustomersOnly: false, firstOrderOnly: false, fulfilmentType: "ALL", maxRedemptions: 1, maxRedemptionsPerCustomer: 1, canCombineWithOtherPromotions: false, canCombineWithEventDiscounts: true });
    const { a: userA } = await loginAs(ROLES.CUSTOMER, "limit-user@example.com");
    const first = await userA.post("/api/v1/orders/checkout").send(checkoutPayload(String(product._id), "LIMIT1"));
    expect(first.status).toBe(201);
    // finalize by verifying
    paystack.verifyTransaction.mockImplementationOnce(async (reference: string) => ({ status: "success", reference, amount: first.body.data.order.totalPesewas, currency: "GHS", paidAt: new Date().toISOString(), channel: "card", gatewayResponse: "ok", transactionId: "tx1", customerEmail: null, authorization: { channel: "card" }, raw: {} }));
    await userA.get(`/api/v1/orders/verify?reference=${encodeURIComponent(first.body.data.order.payment.reference)}`);

    const second = await userA.post("/api/v1/orders/checkout").send(checkoutPayload(String(product._id), "LIMIT1"));
    expect(second.status).toBeGreaterThanOrEqual(400);
  });

  it("releases reservation on failed payment and handles duplicate webhook", async () => {
    const { a } = await loginAs(ROLES.ADMIN, "admin-promos6@example.com");
    const { product } = await seedMenu();
    await a.post("/api/v1/admin/promotions").send({ name: "FailRelease", code: "FAIL1", discountType: "FIXED_AMOUNT", discountValue: 500, status: "ACTIVE", isAutomatic: false, scope: "ORDER", eligibleProductIds: [], eligibleCategorySlugs: [], excludedProductIds: [], minSubtotalPesewas: 0, maxRedemptions: 1, newCustomersOnly: false, firstOrderOnly: false, fulfilmentType: "ALL", canCombineWithOtherPromotions: false, canCombineWithEventDiscounts: true });
    const checkout = await request(app).post("/api/v1/orders/checkout").send(checkoutPayload(String(product._id), "FAIL1"));
    expect(checkout.status).toBe(201);
    const ref = checkout.body.data.order.payment.reference;
    const amount = checkout.body.data.order.totalPesewas;

    paystack.verifyTransaction.mockImplementationOnce(async (reference: string) => ({ status: "failed", reference, amount, currency: "GHS", paidAt: null, channel: "card", gatewayResponse: "failed", transactionId: "txf", customerEmail: null, authorization: { channel: "card" }, raw: {} }));
    await request(app).get(`/api/v1/orders/verify?reference=${encodeURIComponent(ref)}`);

    const redemption = await PromotionRedemptionModel.findOne({ paymentReference: ref }).lean();
    expect(["RELEASED", "FAILED"]).toContain(redemption?.status);

    // after release, can be used again because limit not consumed
    const checkout2 = await request(app).post("/api/v1/orders/checkout").send(checkoutPayload(String(product._id), "FAIL1"));
    expect(checkout2.status).toBe(201);

    // duplicate webhook should be idempotent
    const ref2 = checkout2.body.data.order.payment.reference;
    const amount2 = checkout2.body.data.order.totalPesewas;
    paystack.verifyTransaction.mockImplementation(async (reference: string) => ({ status: "success", reference, amount: reference === ref2 ? amount2 : amount, currency: "GHS", paidAt: new Date().toISOString(), channel: "card", gatewayResponse: "ok", transactionId: "tx2", customerEmail: null, authorization: { channel: "card" }, raw: {} }));
    const body = JSON.stringify({ event: "charge.success", data: { reference: ref2, amount: amount2, status: "success" } });
    await request(app).post("/api/v1/payments/webhook/paystack").set("x-paystack-signature", "test").set("content-type", "application/json").send(body);
    await request(app).post("/api/v1/payments/webhook/paystack").set("x-paystack-signature", "test").set("content-type", "application/json").send(body);
    const applied = await PromotionRedemptionModel.find({ paymentReference: ref2, status: "APPLIED" }).lean();
    expect(applied.length).toBe(1);
  });

  it("blocks unauthorized admin access", async () => {
    const { a } = await loginAs(ROLES.CUSTOMER, "cust-no-admin@example.com");
    const res = await a.get("/api/v1/admin/promotions");
    expect([401, 403]).toContain(res.status);
  });
});
