import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { hashPassword } from "../modules/auth/auth.service.js";
import { UserModel } from "../modules/users/user.model.js";
import { SessionModel } from "../modules/auth/session.model.js";
import { PasswordResetTokenModel } from "../modules/auth/password-reset-token.model.js";
import { NotificationModel } from "../modules/notifications/notification.model.js";
import { OrderModel } from "../modules/orders/order.model.js";
import { CategoryModel } from "../modules/categories/category.model.js";
import { ProductModel } from "../modules/products/product.model.js";
import { BusinessSettingsModel } from "../modules/settings/business-settings.model.js";
import { ROLES, ACCOUNT_STATUSES, ORDER_STATUSES, PAYMENT_STATUSES, FULFILMENT_TYPES } from "@bijou/shared";

vi.mock("../modules/payments/paystack.service.js", async () => {
  const actual = await vi.importActual<any>("../modules/payments/paystack.service.js");
  return {
    ...actual,
    initializeTransaction: vi.fn(async ({ reference }: any) => ({
      reference,
      authorizationUrl: "https://paystack.test/checkout",
      accessCode: "access_123",
    })),
    verifyTransaction: vi.fn(async ({ reference }: any) => ({
      reference,
      status: "success",
      amount: 5000,
      currency: "GHS",
      paidAt: new Date().toISOString(),
      channel: "card",
      gatewayResponse: "Successful",
      transactionId: "tx_1",
      authorization: { channel: "card" },
      customer: { email: "buyer@example.com" },
      raw: { status: true },
    })),
    verifyWebhookSignature: vi.fn(() => true),
  };
});

function hashResetToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function seedCustomer() {
  const passwordHash = await hashPassword("Password123!");
  const user = await UserModel.create({
    fullName: "Test Customer",
    email: "customer@example.com",
    phone: "0240000000",
    passwordHash,
    role: ROLES.CUSTOMER,
    accountStatus: ACCOUNT_STATUSES.ACTIVE,
  });
  return user;
}

async function seedOrderForUser(userId: string) {
  const cat = await CategoryModel.create({ name: "Meals", slug: "meals", description: "Meals", sortOrder: 1, isActive: true });
  const product = await ProductModel.create({
    name: "Jollof",
    slug: "jollof",
    description: "Tasty",
    categoryId: cat._id,
    images: ["https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80"],
    pricePesewas: 5000,
    availability: "AVAILABLE",
    isActive: true,
    featured: false,
    popular: false,
    customizationGroups: [],
    preparationNotes: null,
  });
  await BusinessSettingsModel.create({ key: "default" } as any);
  return { product };
}

describe("Phase 11B password reset", () => {
  beforeEach(async () => {
    // collections cleared by global setup
  });

  it("returns generic success for existing and nonexistent accounts", async () => {
    const app = createApp();
    await seedCustomer();

    const existing = await request(app).post("/api/v1/auth/forgot-password").send({ email: "customer@example.com" });
    const missing = await request(app).post("/api/v1/auth/forgot-password").send({ email: "missing@example.com" });

    expect(existing.status).toBe(200);
    expect(missing.status).toBe(200);
    expect(existing.body.data.message).toMatch(/If an account/i);
    expect(missing.body.data.message).toMatch(/If an account/i);
    expect(existing.body.data.message).toBe(missing.body.data.message);

    const tokens = await PasswordResetTokenModel.find({}).lean();
    expect(tokens.length).toBe(1);
    expect((tokens[0] as any).tokenHash).toBeTruthy();
  });

  it("resets password with valid token, invalidates sessions, and blocks reuse/invalid/expired tokens", async () => {
    const app = createApp();
    const user = await seedCustomer();
    const agent = request.agent(app);

    const login = await agent.post("/api/v1/auth/login").send({ email: "customer@example.com", password: "Password123!" });
    expect(login.status).toBe(200);

    const rawToken = "valid-reset-token-1234567890";
    await PasswordResetTokenModel.create({
      userId: user._id,
      tokenHash: hashResetToken(rawToken),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      usedAt: null,
      requestedIp: null,
      requestedUserAgent: null,
    });

    const bad = await request(app).post("/api/v1/auth/reset-password").send({ token: "invalid-token-1234567890", password: "NewPassword123!" });
    expect(bad.status).toBe(400);

    const expiredToken = "expired-reset-token-1234567890";
    await PasswordResetTokenModel.create({
      userId: user._id,
      tokenHash: hashResetToken(expiredToken),
      expiresAt: new Date(Date.now() - 60 * 1000),
      usedAt: null,
      requestedIp: null,
      requestedUserAgent: null,
    });
    const expired = await request(app).post("/api/v1/auth/reset-password").send({ token: expiredToken, password: "NewPassword123!" });
    expect(expired.status).toBe(400);

    const okReset = await request(app).post("/api/v1/auth/reset-password").send({ token: rawToken, password: "NewPassword123!" });
    expect(okReset.status).toBe(200);
    expect(okReset.body.data.message).toMatch(/reset successfully/i);

    // old session invalidated
    const me = await agent.get("/api/v1/auth/me");
    expect(me.status).toBe(401);

    // new password works
    const relogin = await request(app).post("/api/v1/auth/login").send({ email: "customer@example.com", password: "NewPassword123!" });
    expect(relogin.status).toBe(200);

    // reused token fails
    const reuse = await request(app).post("/api/v1/auth/reset-password").send({ token: rawToken, password: "AnotherPassword123!" });
    expect(reuse.status).toBe(400);

    const sessions = await SessionModel.find({ userId: user._id, revokedAt: null }).lean();
    // only the relogin session should be active
    expect(sessions.length).toBe(1);
  });

  it("validates reset token endpoint", async () => {
    const app = createApp();
    const user = await seedCustomer();
    const rawToken = "validate-reset-token-1234567890";
    await PasswordResetTokenModel.create({ userId: user._id, tokenHash: hashResetToken(rawToken), expiresAt: new Date(Date.now() + 30 * 60 * 1000), usedAt: null, requestedIp: null, requestedUserAgent: null });

    const valid = await request(app).get(`/api/v1/auth/reset-password/validate?token=${encodeURIComponent(rawToken)}`);
    const invalid = await request(app).get(`/api/v1/auth/reset-password/validate?token=bad-token-1234567890`);
    expect(valid.status).toBe(200);
    expect(valid.body.data.valid).toBe(true);
    expect(invalid.status).toBe(200);
    expect(invalid.body.data.valid).toBe(false);
  });
});

describe("Phase 11B notifications", () => {
  it("creates in-app notification on verified payment and does not duplicate on repeated verify/webhook", async () => {
    const app = createApp();
    const user = await seedCustomer();
    const agent = request.agent(app);
    const login = await agent.post("/api/v1/auth/login").send({ email: "customer@example.com", password: "Password123!" });
    expect(login.status).toBe(200);

    const { product } = await seedOrderForUser(String(user._id));
    const checkout = await agent.post("/api/v1/orders/checkout").send({
      customer: { fullName: "Test Customer", phone: "0240000000", email: "customer@example.com" },
      fulfilmentType: FULFILMENT_TYPES.PICKUP,
      pickup: { pickupTime: "ASAP" },
      items: [{ productId: String(product._id), quantity: 1, selectedOptionIds: [], specialInstructions: "" }],
      promoCode: "",
      paymentChannels: ["card"],
    });
    expect(checkout.status).toBe(201);
    const ref = checkout.body.data.order.payment.reference as string;
    const orderRef = checkout.body.data.order.reference as string;

    const verify = await request(app).get(`/api/v1/orders/verify?reference=${encodeURIComponent(ref)}`);
    expect(verify.status).toBe(200);

    // duplicate verify call
    await request(app).get(`/api/v1/orders/verify?reference=${encodeURIComponent(ref)}`);
    // webhook duplicate (signature mocked true)
    await request(app)
      .post("/api/v1/payments/webhook")
      .set("x-paystack-signature", "test-signature")
      .send({ event: "charge.success", data: { reference: ref, amount: 5000, currency: "GHS" } });

    const paymentNotifs = await NotificationModel.find({ userId: user._id, type: "PAYMENT_SUCCESS", channel: "IN_APP" }).lean();
    expect(paymentNotifs).toHaveLength(1);

    const placedNotifs = await NotificationModel.find({ userId: user._id, type: "ORDER_PLACED", channel: "IN_APP" }).lean();
    expect(placedNotifs).toHaveLength(1);

    const unread = await agent.get("/api/v1/notifications/unread-count");
    expect(unread.status).toBe(200);
    expect(unread.body.data.unreadCount).toBeGreaterThanOrEqual(2);

    const list = await agent.get("/api/v1/notifications?page=1&limit=20");
    expect(list.status).toBe(200);
    expect(list.body.data.notifications.length).toBeGreaterThanOrEqual(2);

    const notifId = list.body.data.notifications[0].id;
    const mark = await agent.patch(`/api/v1/notifications/${notifId}/read`);
    expect(mark.status).toBe(200);

    // cannot access other user's notifications
    const otherAgent = request.agent(app);
    const otherReg = await otherAgent.post("/api/v1/auth/register").send({ fullName: "Other User", email: "other@example.com", phone: "0240000001", password: "Password123!" });
    expect(otherReg.status).toBe(201);
    const otherList = await otherAgent.get("/api/v1/notifications");
    expect(otherList.status).toBe(200);
    expect(otherList.body.data.notifications.find((n: any) => n.orderReference === orderRef)).toBeUndefined();
  });

  it("admin notification routes require admin/manager role", async () => {
    const app = createApp();
    const customer = request.agent(app);
    await customer.post("/api/v1/auth/register").send({ fullName: "Cust", email: "cust2@example.com", phone: "0240000002", password: "Password123!" });
    const res = await customer.get("/api/v1/admin/notifications");
    expect([401, 403]).toContain(res.status);
  });
});
