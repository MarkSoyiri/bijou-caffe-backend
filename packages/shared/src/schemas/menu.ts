import { z } from "zod";

export const customizationOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).max(120),
  priceDeltaPesewas: z.number().int().min(0).default(0),
  isAvailable: z.boolean().default(true),
});

export const customizationGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  type: z.enum(["single", "multiple"]),
  required: z.boolean().default(false),
  minSelections: z.number().int().min(0).default(0),
  maxSelections: z.number().int().positive().nullable().default(null),
  options: z.array(customizationOptionSchema).default([]),
});

export const categorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(140).regex(/^[a-z0-9-]+$/),
  description: z.string().trim().max(500).nullable().optional(),
  image: z.string().url().nullable().optional(),
  displayOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

export const productSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(180).regex(/^[a-z0-9-]+$/),
  description: z.string().trim().max(2000).nullable().optional(),
  categoryId: z.string().min(1),
  images: z.array(z.string().url()).default([]),
  pricePesewas: z.number().int().min(0),
  availability: z.enum(["AVAILABLE", "UNAVAILABLE"]).default("AVAILABLE"),
  featured: z.boolean().default(false),
  popular: z.boolean().default(false),
  signature: z.boolean().default(false),
  signatureOrder: z.number().int().default(0),
  customizationGroups: z.array(customizationGroupSchema).default([]),
  preparationNotes: z.string().trim().max(500).nullable().optional(),
});

export const productQuerySchema = z.object({
  category: z.string().optional(),
  search: z.string().optional(),
  available: z.enum(["true", "false"]).optional(),
  featured: z.enum(["true", "false"]).optional(),
  popular: z.enum(["true", "false"]).optional(),
  signature: z.enum(["true", "false"]).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(12),
});

export type ProductQuery = z.infer<typeof productQuerySchema>;
