import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { ACCOUNT_STATUSES, ROLES } from "@bijou/shared";

let app: Express;
let UserModel: any;
let AdminUserModel: any;
let RiderModel: any;
let hashPassword: (p: string) => Promise<string>;

beforeAll(async () => {
  const appMod = await import("../app.js");
  app = appMod.createApp();
  UserModel = (await import("../modules/users/user.model.js")).UserModel;
  AdminUserModel = (await import("../modules/admins/admin-user.model.js")).AdminUserModel;
  RiderModel = (await import("../modules/riders/rider.model.js")).RiderModel;
  hashPassword = (await import("../modules/auth/auth.service.js")).hashPassword;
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
  if (user.role === ROLES.ADMIN || user.role === ROLES.MANAGER || user.role === ROLES.KITCHEN_STAFF) {
    await AdminUserModel.create({
      userId: user._id,
      adminRole: user.role,
      permissions: user.role === ROLES.ADMIN ? ["*"] : [],
      accountStatus: user.accountStatus,
    });
  }
  if (user.role === ROLES.RIDER) {
    await RiderModel.create({
      userId: user._id,
      vehicleType: "Bike",
      vehicleRegistration: "GH-1234",
      availability: "OFFLINE",
      accountStatus: user.accountStatus,
    });
  }
  return { user, password };
}

function agent() {
  return request.agent(app);
}

describe("Auth", () => {
  it("registers a customer", async () => {
    const res = await request(app).post("/api/v1/auth/register").send({
      fullName: "Ama Mensah",
      email: "ama@example.com",
      phone: "+233201234567",
      password: "Password123!",
    });
    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.user.email).toBe("ama@example.com");
    expect(res.body.data.user.role).toBe(ROLES.CUSTOMER);
    const cookies = res.headers["set-cookie"];
    const cookieList = Array.isArray(cookies) ? cookies : cookies ? [cookies] : [];
    expect(cookieList.some((c: string) => c.includes("bijou.sid"))).toBe(true);
  });

  it("rejects duplicate account registration", async () => {
    const payload = {
      fullName: "Ama Mensah",
      email: "dup@example.com",
      phone: "+233201234567",
      password: "Password123!",
    };
    const first = await request(app).post("/api/v1/auth/register").send(payload);
    expect(first.status).toBe(201);
    const second = await request(app).post("/api/v1/auth/register").send(payload);
    expect(second.status).toBe(409);
    expect(second.body.ok).toBe(false);
  });

  it("logs in with correct credentials", async () => {
    const { user, password } = await createUser({ email: "login@example.com", role: ROLES.CUSTOMER });
    const res = await request(app).post("/api/v1/auth/login").send({ email: user.email, password });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.user.email).toBe("login@example.com");
    const cookies = res.headers["set-cookie"];
    const cookieList = Array.isArray(cookies) ? cookies : cookies ? [cookies] : [];
    expect(cookieList.some((c: string) => c.includes("bijou.sid"))).toBe(true);
  });

  it("rejects login with incorrect credentials", async () => {
    const { user } = await createUser({ email: "badpass@example.com", role: ROLES.CUSTOMER });
    const res = await request(app).post("/api/v1/auth/login").send({ email: user.email, password: "WrongPassword123!" });
    expect(res.status).toBe(401);
    expect(res.body.ok).toBe(false);
  });

  it("logs out and clears session", async () => {
    const a = agent();
    await a.post("/api/v1/auth/register").send({
      fullName: "Logout User",
      email: "logout@example.com",
      phone: "+233201234567",
      password: "Password123!",
    });
    const meBefore = await a.get("/api/v1/auth/me");
    expect(meBefore.status).toBe(200);

    const logout = await a.post("/api/v1/auth/logout");
    expect(logout.status).toBe(200);
    expect(logout.body.ok).toBe(true);

    const meAfter = await a.get("/api/v1/auth/me");
    expect(meAfter.status).toBe(401);
  });

  it("rejects invalid sessions", async () => {
    const res = await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", ["bijou.sid=not-a-real-session-token"]);
    expect(res.status).toBe(401);
    expect(res.body.ok).toBe(false);
  });

  it("rejects suspended accounts on login", async () => {
    const { user, password } = await createUser({
      email: "suspended@example.com",
      role: ROLES.CUSTOMER,
      accountStatus: ACCOUNT_STATUSES.SUSPENDED,
    });
    const res = await request(app).post("/api/v1/auth/login").send({ email: user.email, password });
    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
  });

  it("rejects an existing session when account becomes suspended", async () => {
    const { user, password } = await createUser({ email: "suspend-later@example.com", role: ROLES.CUSTOMER });
    const a = agent();
    const login = await a.post("/api/v1/auth/login").send({ email: user.email, password });
    expect(login.status).toBe(200);
    await UserModel.updateOne({ _id: user._id }, { $set: { accountStatus: ACCOUNT_STATUSES.SUSPENDED } });
    const me = await a.get("/api/v1/auth/me");
    expect(me.status).toBe(403);
    expect(me.body.ok).toBe(false);
  });
});

describe("RBAC", () => {
  it("protects admin routes from unauthenticated users", async () => {
    const res = await request(app).get("/api/v1/admin/dashboard");
    expect(res.status).toBe(401);
  });

  it("protects admin routes from customers", async () => {
    const { user, password } = await createUser({ email: "cust@example.com", role: ROLES.CUSTOMER });
    const a = agent();
    await a.post("/api/v1/auth/login").send({ email: user.email, password });
    const res = await a.get("/api/v1/admin/dashboard");
    expect(res.status).toBe(403);
  });

  it("allows admin to access admin dashboard", async () => {
    const { user, password } = await createUser({ email: "admin@example.com", role: ROLES.ADMIN });
    const a = agent();
    await a.post("/api/v1/auth/login").send({ email: user.email, password });
    const res = await a.get("/api/v1/admin/dashboard");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it("protects rider routes from customers and admins", async () => {
    const customer = await createUser({ email: "c2@example.com", role: ROLES.CUSTOMER });
    const admin = await createUser({ email: "a2@example.com", role: ROLES.ADMIN });
    const ca = agent();
    await ca.post("/api/v1/auth/login").send({ email: customer.user.email, password: customer.password });
    expect((await ca.get("/api/v1/rider/me")).status).toBe(403);

    const aa = agent();
    await aa.post("/api/v1/auth/login").send({ email: admin.user.email, password: admin.password });
    expect((await aa.get("/api/v1/rider/me")).status).toBe(403);
  });

  it("allows rider to access rider endpoints", async () => {
    const { user, password } = await createUser({ email: "rider@example.com", role: ROLES.RIDER });
    const a = agent();
    await a.post("/api/v1/auth/login").send({ email: user.email, password });
    const res = await a.get("/api/v1/rider/me");
    expect(res.status).toBe(200);
    const role = res.body.data?.user?.role ?? res.body.data?.rider?.user?.role;
    expect(role).toBe(ROLES.RIDER);
  });

  it("enforces kitchen staff permissions", async () => {
    const kitchen = await createUser({ email: "kitchen@example.com", role: ROLES.KITCHEN_STAFF });
    const a = agent();
    await a.post("/api/v1/auth/login").send({ email: kitchen.user.email, password: kitchen.password });

    const kitchenOrders = await a.get("/api/v1/admin/kitchen/orders");
    expect(kitchenOrders.status).toBe(200);

    const finance = await a.get("/api/v1/admin/finance/overview");
    expect(finance.status).toBe(403);

    const dashboard = await a.get("/api/v1/admin/dashboard");
    expect(dashboard.status).toBe(403);
  });

  it("prevents unauthorized cross-user access to auth profile", async () => {
    const u1 = await createUser({ email: "u1@example.com", role: ROLES.CUSTOMER });
    const u2 = await createUser({ email: "u2@example.com", role: ROLES.CUSTOMER });
    const a1 = agent();
    const a2 = agent();
    await a1.post("/api/v1/auth/login").send({ email: u1.user.email, password: u1.password });
    await a2.post("/api/v1/auth/login").send({ email: u2.user.email, password: u2.password });

    const me1 = await a1.get("/api/v1/auth/me");
    const me2 = await a2.get("/api/v1/auth/me");
    expect(me1.body.data.user.id).not.toBe(me2.body.data.user.id);
    expect(me1.body.data.user.email).toBe("u1@example.com");
    expect(me2.body.data.user.email).toBe("u2@example.com");
  });
});
