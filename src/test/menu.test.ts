import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";

let app: Express;
let CategoryModel: any;
let ProductModel: any;

beforeAll(async () => {
  const appMod = await import("../app.js");
  app = appMod.createApp();
  CategoryModel = (await import("../modules/categories/category.model.js")).CategoryModel;
  ProductModel = (await import("../modules/products/product.model.js")).ProductModel;
});

async function seed() {
  const cat = await CategoryModel.create({
    name: "Drinks",
    slug: "drinks",
    description: "Beverages",
    image: null,
    displayOrder: 1,
    isActive: true,
  });
  const cat2 = await CategoryModel.create({
    name: "Main Plates",
    slug: "main-plates",
    description: "Main dishes",
    image: null,
    displayOrder: 2,
    isActive: true,
  });
  await ProductModel.create({
    name: "Iced Coffee",
    slug: "iced-coffee",
    description: "Cold coffee drink",
    categoryId: cat._id,
    images: ["https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80"],
    pricePesewas: 3500,
    availability: "AVAILABLE",
    featured: true,
    popular: true,
    customizationGroups: [],
    preparationNotes: null,
  });
  await ProductModel.create({
    name: "Secret Drink",
    slug: "secret-drink",
    description: "Hidden",
    categoryId: cat._id,
    images: [],
    pricePesewas: 2000,
    availability: "UNAVAILABLE",
    featured: false,
    popular: false,
    customizationGroups: [],
    preparationNotes: null,
  });
  await ProductModel.create({
    name: "Jollof Plate",
    slug: "jollof-plate",
    description: "Rice dish",
    categoryId: cat2._id,
    images: [],
    pricePesewas: 6500,
    availability: "AVAILABLE",
    featured: false,
    popular: true,
    customizationGroups: [],
    preparationNotes: null,
  });
}

describe("Menu API", () => {
  it("retrieves categories", async () => {
    await seed();
    const res = await request(app).get("/api/v1/menu/categories");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.data.categories.length).toBe(2);
    expect(res.body.data.categories[0]).toHaveProperty("slug");
  });

  it("retrieves menu payload", async () => {
    await seed();
    const res = await request(app).get("/api/v1/menu");
    expect(res.status).toBe(200);
    expect(res.body.data.categories.length).toBe(2);
    expect(res.body.data.products.length).toBe(2); // unavailable excluded
  });

  it("retrieves products with pagination shape", async () => {
    await seed();
    const res = await request(app).get("/api/v1/products?limit=1&page=1");
    expect(res.status).toBe(200);
    expect(res.body.data.items.length).toBe(1);
    expect(res.body.data.total).toBe(2);
    expect(res.body.data.page).toBe(1);
  });

  it("filters products by category and search", async () => {
    await seed();
    const byCat = await request(app).get("/api/v1/products?category=drinks");
    expect(byCat.status).toBe(200);
    expect(byCat.body.data.items.every((p: any) => p.category?.slug === "drinks")).toBe(true);

    const bySearch = await request(app).get("/api/v1/products?search=jollof");
    expect(bySearch.status).toBe(200);
    expect(bySearch.body.data.items.length).toBe(1);
    expect(bySearch.body.data.items[0].slug).toBe("jollof-plate");
  });

  it("retrieves a product by slug and returns 404 for invalid slug", async () => {
    await seed();
    const okRes = await request(app).get("/api/v1/products/iced-coffee");
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.product.slug).toBe("iced-coffee");

    const bad = await request(app).get("/api/v1/products/not-a-real-product");
    expect(bad.status).toBe(404);
  });

  it("does not expose unavailable products in public listing", async () => {
    await seed();
    const res = await request(app).get("/api/v1/products");
    expect(res.status).toBe(200);
    expect(res.body.data.items.find((p: any) => p.slug === "secret-drink")).toBeUndefined();
  });
});
