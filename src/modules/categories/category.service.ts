import { CategoryModel } from "./category.model.js";
import { notFound, conflict } from "../../utils/errors.js";
import type { Category } from "@bijou/shared";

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

export async function adminListCategories() {
  const docs = await CategoryModel.find().sort({ displayOrder: 1, name: 1 });
  return { categories: docs.map(serializeCategory) };
}

export async function adminCreateCategory(input: any) {
  const existing = await CategoryModel.findOne({ slug: input.slug });
  if (existing) throw conflict("Category slug already exists");
  const doc = await CategoryModel.create(input);
  return { category: serializeCategory(doc) };
}

export async function adminUpdateCategory(id: string, input: any) {
  if (input.slug) {
    const existing = await CategoryModel.findOne({ slug: input.slug, _id: { $ne: id } });
    if (existing) throw conflict("Category slug already exists");
  }
  const doc = await CategoryModel.findByIdAndUpdate(id, input, { new: true, runValidators: true });
  if (!doc) throw notFound("Category not found");
  return { category: serializeCategory(doc) };
}

export async function adminArchiveCategory(id: string) {
  const doc = await CategoryModel.findByIdAndUpdate(id, { isActive: false }, { new: true });
  if (!doc) throw notFound("Category not found");
  return { category: serializeCategory(doc) };
}
