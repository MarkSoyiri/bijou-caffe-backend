import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { ACCOUNT_STATUSES, ROLES } from "@bijou/shared";

let app: Express;
let UserModel: any;
let AdminUserModel: any;
let hashPassword: (p: string) => Promise<string>;

beforeAll(async () => {
  const appMod = await import("../app.js");
  app = appMod.createApp();
  UserModel = (await import("../modules/users/user.model.js")).UserModel;
  AdminUserModel = (await import("../modules/admins/admin-user.model.js")).AdminUserModel;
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
  return { user, password };
}

function agent() { return request.agent(app); }

async function loginAs(email: string, password: string) {
  const a = agent();
  const res = await a.post("/api/v1/auth/login").send({ email, password });
  expect(res.status).toBe(200);
  return a;
}

describe("Admin staff management", () => {
  it("allows admin to create, list, search, and view staff", async () => {
    const { user: admin, password } = await createUser({ role: ROLES.ADMIN, email: "admin-staff@example.com", fullName: "Admin User" });
    const a = await loginAs(admin.email, password);

    const createRes = await a.post("/api/v1/admin/staff").send({
      fullName: "Kitchen One",
      email: "kitchen1@example.com",
      phone: "+233201111111",
      password: "Password123!",
      role: ROLES.KITCHEN_STAFF,
      department: "Kitchen",
      jobTitle: "Line Cook",
      employmentType: "FULL_TIME",
      startDate: "2026-01-10",
    });
    expect(createRes.status).toBe(201);
    expect(createRes.body.ok).toBe(true);
    expect(createRes.body.data.staff.email).toBe("kitchen1@example.com");
    expect(createRes.body.data.staff.employee.department).toBe("Kitchen");

    const listRes = await a.get("/api/v1/admin/staff?page=1&limit=10&search=Kitchen");
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.total).toBeGreaterThanOrEqual(1);
    expect(listRes.body.data.staff.some((s: any) => s.email === "kitchen1@example.com")).toBe(true);

    const id = createRes.body.data.staff.id;
    const detailRes = await a.get(`/api/v1/admin/staff/${id}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.staff.employee.jobTitle).toBe("Line Cook");
  });

  it("supports role assignment, status changes, and prevents self-deactivation", async () => {
    const { user: admin, password } = await createUser({ role: ROLES.ADMIN, email: "admin2@example.com", fullName: "Admin Two" });
    const a = await loginAs(admin.email, password);
    const created = await a.post("/api/v1/admin/staff").send({
      fullName: "Manager One",
      email: "manager1@example.com",
      password: "Password123!",
      role: ROLES.MANAGER,
      department: "Management",
      jobTitle: "Shift Manager",
    });
    const id = created.body.data.staff.id;

    const roleRes = await a.post("/api/v1/admin/staff/roles/assign").send({ userId: id, role: ROLES.ADMIN });
    expect(roleRes.status).toBe(200);
    expect(roleRes.body.data.staff.role).toBe(ROLES.ADMIN);

    const statusRes = await a.post(`/api/v1/admin/staff/${id}/status`).send({ accountStatus: "SUSPENDED" });
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.staff.accountStatus).toBe("SUSPENDED");

    const selfRes = await a.post(`/api/v1/admin/staff/${admin._id}/status`).send({ accountStatus: "DISABLED" });
    expect(selfRes.status).toBe(403);
  });

  it("manages leave requests with overlap protection and review", async () => {
    const { user: admin, password } = await createUser({ role: ROLES.ADMIN, email: "admin3@example.com" });
    const a = await loginAs(admin.email, password);
    const created = await a.post("/api/v1/admin/staff").send({
      fullName: "Rider One",
      email: "rider1@example.com",
      password: "Password123!",
      role: ROLES.RIDER,
      department: "Delivery",
      jobTitle: "Dispatch Rider",
    });
    const userId = created.body.data.staff.id;

    const leave1 = await a.post("/api/v1/admin/staff/leave-requests").send({ userId, startDate: "2026-12-10", endDate: "2026-12-12", type: "ANNUAL", reason: "Trip" });
    expect(leave1.status).toBe(201);

    const overlap = await a.post("/api/v1/admin/staff/leave-requests").send({ userId, startDate: "2026-12-11", endDate: "2026-12-13", type: "ANNUAL" });
    expect(overlap.status).toBe(409);

    const approve = await a.patch(`/api/v1/admin/staff/leave-requests/${leave1.body.data.leaveRequest.id}`).send({ status: "APPROVED" });
    expect(approve.status).toBe(200);
    expect(approve.body.data.leaveRequest.status).toBe("APPROVED");

    const leave2 = await a.post("/api/v1/admin/staff/leave-requests").send({ userId, startDate: "2026-12-20", endDate: "2026-12-21", type: "SICK", reason: "Rest" });
    expect(leave2.status).toBe(201);
    const reject = await a.patch(`/api/v1/admin/staff/leave-requests/${leave2.body.data.leaveRequest.id}`).send({ status: "REJECTED", reviewNote: "Insufficient coverage" });
    expect(reject.status).toBe(200);
    expect(reject.body.data.leaveRequest.status).toBe("REJECTED");
  });

  it("manages availability and clock records", async () => {
    const { user: admin, password } = await createUser({ role: ROLES.ADMIN, email: "admin4@example.com" });
    const a = await loginAs(admin.email, password);
    const created = await a.post("/api/v1/admin/staff").send({
      fullName: "Support One",
      email: "support1@example.com",
      password: "Password123!",
      role: ROLES.MANAGER,
      department: "Customer Support",
      jobTitle: "Support Lead",
    });
    const userId = created.body.data.staff.id;

    const avail = await a.post("/api/v1/admin/staff/availability").send({ userId, type: "WEEKLY", dayOfWeek: 1, startTime: "09:00", endTime: "17:00", status: "AVAILABLE" });
    expect(avail.status).toBe(201);

    const list = await a.get(`/api/v1/admin/staff/${userId}/availability`);
    expect(list.status).toBe(200);
    expect(list.body.data.availability.length).toBe(1);

    const clockIn = await a.post(`/api/v1/admin/staff/${userId}/clock-in`).send({});
    expect(clockIn.status).toBe(201);
    const clockOut = await a.post(`/api/v1/admin/staff/${userId}/clock-out`).send({});
    expect(clockOut.status).toBe(200);
    expect(clockOut.body.data.clockRecord.clockOutAt).toBeTruthy();
  });

  it("blocks non-admin staff management access", async () => {
    const { user: manager, password } = await createUser({ role: ROLES.MANAGER, email: "manager-nope@example.com" });
    const a = await loginAs(manager.email, password);
    const res = await a.get("/api/v1/admin/staff");
    expect(res.status).toBe(403);
  });
});
