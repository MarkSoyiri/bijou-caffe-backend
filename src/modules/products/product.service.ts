import { ProductModel } from "./product.model.js";
import { CategoryModel } from "../categories/category.model.js";
import { notFound, conflict } from "../../utils/errors.js";
import type { Product, Category } from "@bijou/shared";

export function serializeCategory(doc: any): Category {
  return {
    id: String(doc._id),
    name: doc.name,
    slug: doc.slug,
    description: doc.description ?? null,
    image: doc.image ?? null,
    displayOrder: doc.displayOrder ?? 0,
    isActive: !!doc.isActive,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

export function serializeProduct(doc: any, category?: any): Product {
  return {
    id: String(doc._id),
    name: doc.name,
    slug: doc.slug,
    description: doc.description ?? null,
    categoryId: String(doc.categoryId?._id ?? doc.categoryId),
    category: category ? serializeCategory(category) : doc.categoryId && typeof doc.categoryId === "object" && doc.categoryId.slug ? serializeCategory(doc.categoryId) : null,
    images: Array.isArray(doc.images) ? doc.images : [],
    pricePesewas: doc.pricePesewas,
    currency: "GHS",
    availability: doc.availability,
    featured: !!doc.featured,
    popular: !!doc.popular,
    signature: !!doc.signature,
    signatureOrder: typeof doc.signatureOrder === "number" ? doc.signatureOrder : 0,
    customizationGroups: Array.isArray(doc.customizationGroups) ? doc.customizationGroups : [],
    preparationNotes: doc.preparationNotes ?? null,
    isArchived: !!doc.isArchived,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

export async function getPublicCategories() {
  const cats = await CategoryModel.find({ isActive: true }).sort({ displayOrder: 1, name: 1 });
  return cats.map(serializeCategory);
}

export async function getPublicMenu() {
  const [categories, products] = await Promise.all([
    CategoryModel.find({ isActive: true }).sort({ displayOrder: 1, name: 1 }),
    ProductModel.find({ isArchived: { $ne: true } }).populate("categoryId").sort({ featured: -1, popular: -1, name: 1 }),
  ]);
  const activeCategoryIds = new Set(categories.map((c) => String(c._id)));
  const visibleProducts = products.filter((p) => activeCategoryIds.has(String((p.categoryId as any)?._id ?? p.categoryId)));
  return {
    categories: categories.map(serializeCategory),
    products: visibleProducts.map((p) => serializeProduct(p)),
  };
}

export interface ProductListQuery {
  category?: string;
  search?: string;
  available?: string;
  featured?: string;
  popular?: string;
  signature?: string;
  page: number;
  limit: number;
}

export async function listPublicProducts(query: ProductListQuery) {
  const filter: Record<string, any> = {
    isArchived: { $ne: true },
  };
  if (query.available === "true") filter.availability = "AVAILABLE";
  if (query.available === "false") filter.availability = "UNAVAILABLE";
  if (query.featured === "true") filter.featured = true;
  if (query.popular === "true") filter.popular = true;
  if (query.signature === "true") filter.signature = true;
  if (query.search) {
    filter.$or = [
      { name: { $regex: query.search, $options: "i" } },
      { description: { $regex: query.search, $options: "i" } },
    ];
  }
  if (query.category) {
    const cat = await CategoryModel.findOne({ slug: query.category, isActive: true });
    if (!cat) return { items: [], total: 0, page: query.page, limit: query.limit };
    filter.categoryId = cat._id;
  }

  const activeCats = await CategoryModel.find({ isActive: true }, { _id: 1 });
  const activeCatIds = activeCats.map((c) => c._id);
  filter.categoryId = filter.categoryId ? filter.categoryId : { $in: activeCatIds };

  const page = query.page;
  const limit = query.limit;
  const skip = (page - 1) * limit;
  const sort = query.signature === "true"
    ? { signatureOrder: 1, featured: -1, popular: -1, name: 1 }
    : { featured: -1, popular: -1, name: 1 };

  const [total, items] = await Promise.all([
    ProductModel.countDocuments(filter),
    ProductModel.find(filter).populate("categoryId").sort(sort as any).skip(skip).limit(limit),
  ]);
  return { items: items.map((p) => serializeProduct(p)), total, page, limit };
}

export async function getPublicProductBySlug(slug: string) {
  const product = await ProductModel.findOne({ slug, isArchived: { $ne: true } }).populate("categoryId");
  if (!product) throw notFound("Product not found");
  const category = product.categoryId as any;
  if (!category || !category.isActive) throw notFound("Product not found");
  return serializeProduct(product);
}

export async function adminListProducts() {
  const products = await ProductModel.find().populate("categoryId").sort({ signature: -1, signatureOrder: 1, name: 1 });
  return { products: products.map((p) => serializeProduct(p)) };
}

export async function adminCreateProduct(input: any) {
  const existing = await ProductModel.findOne({ slug: input.slug });
  if (existing) throw conflict("Product slug already exists");
  const category = await CategoryModel.findById(input.categoryId);
  if (!category) throw notFound("Category not found");
  const doc = await ProductModel.create(input);
  const populated = await ProductModel.findById(doc._id).populate("categoryId");
  return { product: serializeProduct(populated) };
}

export async function adminUpdateProduct(id: string, input: any) {
  const allowed = ["name", "slug", "description", "categoryId", "images", "pricePesewas", "availability", "featured", "popular", "signature", "signatureOrder", "customizationGroups", "preparationNotes", "isArchived"];
  const patch: Record<string, any> = {};
  for (const key of allowed) {
    if (input[key] !== undefined) patch[key] = input[key];
  }
  if (patch.categoryId) {
    const category = await CategoryModel.findById(patch.categoryId);
    if (!category) throw notFound("Category not found");
  }
  if (patch.slug) {
    const existing = await ProductModel.findOne({ slug: patch.slug, _id: { $ne: id } });
    if (existing) throw conflict("Product slug already exists");
  }
  const product = await ProductModel.findByIdAndUpdate(id, patch, { new: true, runValidators: true }).populate("categoryId");
  if (!product) throw notFound("Product not found");
  return { product: serializeProduct(product) };
}

export async function adminArchiveProduct(id: string) {
  const product = await ProductModel.findByIdAndUpdate(id, { isArchived: true, availability: "UNAVAILABLE" }, { new: true }).populate("categoryId");
  if (!product) throw notFound("Product not found");
  return { product: serializeProduct(product) };
}

export async function adminDeleteProduct(id: string) {
  const product = await ProductModel.findByIdAndDelete(id);
  if (!product) throw notFound("Product not found");
  return { id, deleted: true };
}
