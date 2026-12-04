import mongoose from "mongoose";
import type { Experience, Product } from "@bijou/shared";
import { badRequest, conflict, notFound } from "../../utils/errors.js";
import { ProductModel } from "../products/product.model.js";
import { EventModel } from "../events/event.model.js";
import { serializeProduct } from "../products/product.service.js";
import { ExperienceModel, type ExperienceDocument } from "./experience.model.js";

function mapEventRef(doc: any) {
  if (!doc || !doc._id) return null;
  return {
    id: doc._id.toString(),
    title: doc.title,
    slug: doc.slug,
    description: doc.description ?? null,
    image: doc.image ?? null,
    enabled: !!doc.enabled,
    showOnHomepage: !!doc.showOnHomepage,
    showOnSignature: !!doc.showOnSignature,
    recurringDay: doc.recurringDay ?? null,
    startTime: doc.startTime ?? null,
    endTime: doc.endTime ?? null,
    ctaLabel: doc.ctaLabel ?? null,
    ctaHref: doc.ctaHref ?? null,
    featuredGames: doc.featuredGames ?? [],
    reservationEnabled: !!doc.reservationEnabled,
    promotion: doc.promotion ?? null,
    displayOrder: doc.displayOrder ?? 0,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

function mapExperience(doc: any, opts?: { includeArchivedProducts?: boolean }): Experience {
  const rawProducts = Array.isArray(doc.associatedProductIds) ? doc.associatedProductIds : [];
  const associatedProducts: Product[] = rawProducts
    .filter((p: any) => p && typeof p === "object" && p._id)
    .filter((p: any) => opts?.includeArchivedProducts ? true : !p.isArchived)
    .map((p: any) => serializeProduct(p));

  const eventDoc = doc.eventId && typeof doc.eventId === "object" && doc.eventId._id ? doc.eventId : null;

  return {
    id: doc._id.toString(),
    title: doc.title,
    slug: doc.slug,
    description: doc.description ?? null,
    detailedDescription: doc.detailedDescription ?? null,
    mainImage: doc.mainImage ?? null,
    galleryImages: Array.isArray(doc.galleryImages) ? doc.galleryImages : [],
    videoUrl: doc.videoUrl ?? null,
    displayOrder: typeof doc.displayOrder === "number" ? doc.displayOrder : 0,
    published: !!doc.published,
    ctaLabel: doc.ctaLabel ?? null,
    ctaHref: doc.ctaHref ?? null,
    associatedProductIds: rawProducts.map((p: any) => String(p?._id ?? p)),
    eventId: eventDoc ? String(eventDoc._id) : doc.eventId ? String(doc.eventId) : null,
    associatedProducts,
    event: mapEventRef(eventDoc) as any,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

async function validateRefs(input: { associatedProductIds?: string[]; eventId?: string | null }) {
  if (input.associatedProductIds) {
    const ids = [...new Set(input.associatedProductIds)];
    for (const id of ids) {
      if (!mongoose.isValidObjectId(id)) throw badRequest(`Invalid product id: ${id}`);
    }
    if (ids.length > 0) {
      const count = await ProductModel.countDocuments({ _id: { $in: ids }, isArchived: { $ne: true } });
      if (count !== ids.length) throw badRequest("One or more associated products are invalid or archived");
    }
  }
  if (input.eventId) {
    if (!mongoose.isValidObjectId(input.eventId)) throw badRequest("Invalid event id");
    const event = await EventModel.findById(input.eventId).lean();
    if (!event) throw badRequest("Associated event not found");
  }
}

async function ensureSlugUnique(slug: string, excludeId?: string) {
  const filter: any = { slug };
  if (excludeId) filter._id = { $ne: excludeId };
  const existing = await ExperienceModel.findOne(filter).lean();
  if (existing) throw conflict("Experience slug already exists");
}

const adminPopulate = [
  { path: "associatedProductIds", populate: { path: "categoryId" } },
  { path: "eventId" },
];

export async function listPublicExperiences() {
  const docs = await ExperienceModel.find({ published: true, archivedAt: null })
    .sort({ displayOrder: 1, createdAt: 1 })
    .populate(adminPopulate)
    .lean();
  return { experiences: docs.map((d) => mapExperience(d)) };
}

export async function getPublicExperienceBySlug(slug: string) {
  const doc = await ExperienceModel.findOne({ slug, published: true, archivedAt: null })
    .populate(adminPopulate)
    .lean();
  if (!doc) throw notFound("Experience not found");
  return { experience: mapExperience(doc) };
}

export async function adminListExperiences() {
  const docs = await ExperienceModel.find({ archivedAt: null })
    .sort({ displayOrder: 1, createdAt: 1 })
    .populate(adminPopulate)
    .lean();
  return { experiences: docs.map((d) => mapExperience(d, { includeArchivedProducts: true })) };
}

export async function adminGetExperience(id: string) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Experience not found");
  const doc = await ExperienceModel.findById(id).populate(adminPopulate).lean();
  if (!doc || doc.archivedAt) throw notFound("Experience not found");
  return { experience: mapExperience(doc, { includeArchivedProducts: true }) };
}

export async function createExperience(input: any) {
  await ensureSlugUnique(input.slug);
  await validateRefs(input);
  const doc = await ExperienceModel.create({
    ...input,
    description: input.description ?? null,
    detailedDescription: input.detailedDescription ?? null,
    mainImage: input.mainImage ?? null,
    galleryImages: input.galleryImages ?? [],
    videoUrl: input.videoUrl ?? null,
    ctaLabel: input.ctaLabel ?? null,
    ctaHref: input.ctaHref ?? null,
    associatedProductIds: input.associatedProductIds ?? [],
    eventId: input.eventId ?? null,
  });
  const populated = await ExperienceModel.findById(doc._id).populate(adminPopulate).lean();
  return { experience: mapExperience(populated, { includeArchivedProducts: true }) };
}

export async function updateExperience(id: string, input: any) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Experience not found");
  const existing = await ExperienceModel.findById(id);
  if (!existing || existing.archivedAt) throw notFound("Experience not found");
  if (input.slug) await ensureSlugUnique(input.slug, id);
  await validateRefs(input);

  const allowed = [
    "title","slug","description","detailedDescription","mainImage","galleryImages","videoUrl",
    "displayOrder","published","ctaLabel","ctaHref","associatedProductIds","eventId",
  ] as const;
  for (const key of allowed) {
    if (input[key] !== undefined) (existing as any)[key] = input[key];
  }
  await existing.save();
  const populated = await ExperienceModel.findById(id).populate(adminPopulate).lean();
  return { experience: mapExperience(populated, { includeArchivedProducts: true }) };
}

export async function setExperiencePublished(id: string, published: boolean) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Experience not found");
  const doc = await ExperienceModel.findOneAndUpdate(
    { _id: id, archivedAt: null },
    { $set: { published } },
    { new: true }
  ).populate(adminPopulate).lean();
  if (!doc) throw notFound("Experience not found");
  return { experience: mapExperience(doc, { includeArchivedProducts: true }) };
}

export async function archiveExperience(id: string) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Experience not found");
  const doc = await ExperienceModel.findOneAndUpdate(
    { _id: id, archivedAt: null },
    { $set: { archivedAt: new Date(), published: false } },
    { new: true }
  ).populate(adminPopulate).lean();
  if (!doc) throw notFound("Experience not found");
  return { experience: mapExperience(doc, { includeArchivedProducts: true }) };
}

export async function reorderExperiences(items: Array<{ id: string; displayOrder: number }>) {
  const ids = items.map((i) => i.id);
  for (const id of ids) if (!mongoose.isValidObjectId(id)) throw badRequest(`Invalid experience id: ${id}`);
  const count = await ExperienceModel.countDocuments({ _id: { $in: ids }, archivedAt: null });
  if (count !== ids.length) throw badRequest("One or more experiences not found");
  await Promise.all(items.map((item) => ExperienceModel.updateOne({ _id: item.id }, { $set: { displayOrder: item.displayOrder } })));
  return adminListExperiences();
}

export async function setSignatureDishOrder(items: Array<{ id: string; signatureOrder: number; signature?: boolean }>) {
  const ids = items.map((i) => i.id);
  for (const id of ids) if (!mongoose.isValidObjectId(id)) throw badRequest(`Invalid product id: ${id}`);
  const count = await ProductModel.countDocuments({ _id: { $in: ids } });
  if (count !== ids.length) throw badRequest("One or more products not found");
  await Promise.all(items.map((item) => {
    const patch: any = { signatureOrder: item.signatureOrder };
    if (typeof item.signature === "boolean") patch.signature = item.signature;
    return ProductModel.updateOne({ _id: item.id }, { $set: patch });
  }));
  const products = await ProductModel.find({ signature: true, isArchived: { $ne: true } }).populate("categoryId").sort({ signatureOrder: 1, name: 1 });
  return { products: products.map((p) => serializeProduct(p)) };
}
