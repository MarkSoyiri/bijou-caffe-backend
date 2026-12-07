import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { ACCOUNT_STATUSES, ROLES } from "@bijou/shared";

let app: Express;
let UserModel: any;
let AdminUserModel: any;
let CategoryModel: any;
let ProductModel: any;
let EventModel: any;
let ExperienceModel: any;
let AuditLogModel: any;
let hashPassword: (p: string) => Promise<string>;

beforeAll(async () => {
  const appMod = await import("../app.js");
  app = appMod.createApp();
  UserModel = (await import("../modules/users/user.model.js")).UserModel;
  AdminUserModel = (await import("../modules/admins/admin-user.model.js")).AdminUserModel;
  CategoryModel = (await import("../modules/categories/category.model.js")).CategoryModel;
  ProductModel = (await import("../modules/products/product.model.js")).ProductModel;
  EventModel = (await import("../modules/events/event.model.js")).EventModel;
  ExperienceModel = (await import("../modules/experiences/experience.model.js")).ExperienceModel;
  AuditLogModel = (await import("../modules/audit/audit.model.js")).AuditLogModel;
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

function agent() { return request.agent(app); }

async function loginAs(role: string, email: string) {
  const { user, password } = await createUser({ email, role });
  const a = agent();
  const res = await a.post("/api/v1/auth/login").send({ email: user.email, password });
  expect(res.status).toBe(200);
  return { a, user };
}

async function seedBase() {
  const cat = await CategoryModel.create({ name: "Main", slug: "main", description: null, image: null, displayOrder: 0, isActive: true });
  const product = await ProductModel.create({
    name: "Jollof", slug: "jollof", description: "Rice", categoryId: cat._id, images: [], pricePesewas: 5000,
    availability: "AVAILABLE", featured: false, popular: false, signature: true, signatureOrder: 0,
    customizationGroups: [], preparationNotes: null, isArchived: false,
  });
  const event = await EventModel.create({
    title: "Taco Tuesday", slug: "taco-tuesday", description: "Tacos", image: null, enabled: true,
    showOnHomepage: true, showOnSignature: true, recurringDay: 2, startTime: null, endTime: null,
    ctaLabel: "Explore", ctaHref: "/menu", featuredGames: [], reservationEnabled: false, promotion: null, displayOrder: 0,
  });
  return { cat, product, event };
}

const validExp = (overrides: any = {}) => ({
  title: "Signature Dining",
  slug: "signature-dining",
  description: "Desc",
  detailedDescription: "Details",
  mainImage: "/media/signature_poster.jpg",
  galleryImages: [],
  videoUrl: null,
  displayOrder: 0,
  published: false,
  ctaLabel: "Explore",
  ctaHref: "/menu",
  associatedProductIds: [],
  eventId: null,
  ...overrides,
});

describe("Experiences CMS", () => {
  it("lists only published non-archived experiences publicly", async () => {
    await ExperienceModel.create({ ...validExp({ slug: "pub", title: "Pub", published: true, archivedAt: null }) });
    await ExperienceModel.create({ ...validExp({ slug: "draft", title: "Draft", published: false, archivedAt: null }) });
    await ExperienceModel.create({ ...validExp({ slug: "arch", title: "Arch", published: true, archivedAt: new Date() }) });
    const res = await request(app).get("/api/v1/experiences");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.experiences.map((e: any) => e.slug)).toEqual(["pub"]);
  });

  it("does not expose unpublished experience by slug publicly", async () => {
    await ExperienceModel.create({ ...validExp({ slug: "draft-slug", published: false }) });
    const res = await request(app).get("/api/v1/experiences/draft-slug");
    expect(res.status).toBe(404);
  });

  it("admin can create, update, publish, unpublish experience", async () => {
    const { a } = await loginAs(ROLES.ADMIN, "admin-exp@example.com");
    const { product, event } = await seedBase();

    const create = await a.post("/api/v1/admin/experiences").send(validExp({
      associatedProductIds: [String(product._id)],
      eventId: String(event._id),
    }));
    expect(create.status).toBe(201);
    expect(create.body.data.experience.slug).toBe("signature-dining");
    expect(create.body.data.experience.published).toBe(false);

    const id = create.body.data.experience.id;
    const update = await a.patch(`/api/v1/admin/experiences/${id}`).send({ title: "Signature Dining Updated", published: false });
    expect(update.status).toBe(200);
    expect(update.body.data.experience.title).toBe("Signature Dining Updated");

    const publish = await a.post(`/api/v1/admin/experiences/${id}/publish`);
    expect(publish.status).toBe(200);
    expect(publish.body.data.experience.published).toBe(true);

    const pubList = await request(app).get("/api/v1/experiences");
    expect(pubList.body.data.experiences.length).toBe(1);

    const unpublish = await a.post(`/api/v1/admin/experiences/${id}/unpublish`);
    expect(unpublish.status).toBe(200);
    expect(unpublish.body.data.experience.published).toBe(false);
  });

  it("rejects invalid experience data and duplicate slugs", async () => {
    const { a } = await loginAs(ROLES.ADMIN, "admin-exp2@example.com");
    const bad = await a.post("/api/v1/admin/experiences").send({ title: "X" });
    expect(bad.status).toBe(400);

    const ok = await a.post("/api/v1/admin/experiences").send(validExp({ slug: "dup-slug", title: "Dup" }));
    expect(ok.status).toBe(201);
    const dup = await a.post("/api/v1/admin/experiences").send(validExp({ slug: "dup-slug", title: "Dup 2" }));
    expect(dup.status).toBe(409);
  });

  it("validates product and event associations", async () => {
    const { a } = await loginAs(ROLES.ADMIN, "admin-exp3@example.com");
    const badProd = await a.post("/api/v1/admin/experiences").send(validExp({ slug: "bad-prod", associatedProductIds: ["507f1f77bcf86cd799439011"] }));
    expect(badProd.status).toBe(400);

    const badEvent = await a.post("/api/v1/admin/experiences").send(validExp({ slug: "bad-event", eventId: "507f1f77bcf86cd799439011" }));
    expect(badEvent.status).toBe(400);
  });

  it("enforces permission for customer on admin experience routes", async () => {
    const { a } = await loginAs(ROLES.CUSTOMER, "cust-exp@example.com");
    const res = await a.get("/api/v1/admin/experiences");
    expect(res.status).toBe(403);
  });

  it("reorders signature dishes and records audit logs", async () => {
    const { a, user } = await loginAs(ROLES.ADMIN, "admin-exp4@example.com");
    const { cat } = await seedBase();
    const p2 = await ProductModel.create({
      name: "Fried Rice", slug: "fried-rice", description: null, categoryId: cat._id, images: [], pricePesewas: 6000,
      availability: "AVAILABLE", featured: false, popular: false, signature: true, signatureOrder: 1,
      customizationGroups: [], preparationNotes: null, isArchived: false,
    });
    const p1 = await ProductModel.findOne({ slug: "jollof" });

    const reorder = await a.put("/api/v1/admin/experiences/signature-dishes/reorder").send({
      items: [{ id: String(p2._id), signatureOrder: 0, signature: true }, { id: String(p1._id), signatureOrder: 1, signature: true }],
    });
    expect(reorder.status).toBe(200);
    expect(reorder.body.data.products[0].slug).toBe("fried-rice");

    // audit log recorded
    const createRes = await a.post("/api/v1/admin/experiences").send(validExp({ slug: "audit-exp", title: "Audit Exp" }));
    expect(createRes.status).toBe(201);
    const expId = createRes.body.data.experience.id;
    await a.post(`/api/v1/admin/experiences/${expId}/publish`);
    const logs = await AuditLogModel.find({ resourceType: "Experience", resourceId: expId }).lean();
    const actions = logs.map((l: any) => l.action);
    expect(actions).toContain("EXPERIENCE_CREATE");
    expect(actions).toContain("EXPERIENCE_PUBLISH");
  });

  it("archives experience and excludes from public/admin default list, and reorders experiences", async () => {
    const { a } = await loginAs(ROLES.ADMIN, "admin-exp5@example.com");
    const e1 = await a.post("/api/v1/admin/experiences").send(validExp({ slug: "exp-a", title: "Exp A", published: true, displayOrder: 0 }));
    const e2 = await a.post("/api/v1/admin/experiences").send(validExp({ slug: "exp-b", title: "Exp B", published: true, displayOrder: 1 }));
    const id1 = e1.body.data.experience.id;
    const id2 = e2.body.data.experience.id;

    const reorder = await a.put("/api/v1/admin/experiences/reorder").send({ items: [{ id: id1, displayOrder: 1 }, { id: id2, displayOrder: 0 }] });
    expect(reorder.status).toBe(200);
    expect(reorder.body.data.experiences[0].slug).toBe("exp-b");

    const arch = await a.post(`/api/v1/admin/experiences/${id1}/archive`);
    expect(arch.status).toBe(200);
    expect(arch.body.data.experience.published).toBe(false);

    const pub = await request(app).get("/api/v1/experiences");
    expect(pub.body.data.experiences.find((e: any) => e.id === id1)).toBeUndefined();
  });
});
