import { z } from "zod";

export const experienceSchema = z.object({
  title: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(180).regex(/^[a-z0-9-]+$/),
  description: z.string().trim().max(500).nullable().optional(),
  detailedDescription: z.string().trim().max(4000).nullable().optional(),
  mainImage: z.string().trim().min(1).nullable().optional(),
  galleryImages: z.array(z.string().trim().min(1)).max(20).default([]),
  videoUrl: z.string().trim().max(500).nullable().optional(),
  displayOrder: z.number().int().default(0),
  published: z.boolean().default(false),
  ctaLabel: z.string().trim().max(80).nullable().optional(),
  ctaHref: z.string().trim().max(300).nullable().optional(),
  associatedProductIds: z.array(z.string().trim().min(1)).default([]),
  eventId: z.string().trim().min(1).nullable().optional(),
});

export const experienceReorderSchema = z.object({
  items: z.array(
    z.object({
      id: z.string().min(1),
      displayOrder: z.number().int(),
    })
  ).min(1),
});

export const signatureDishOrderSchema = z.object({
  items: z.array(
    z.object({
      id: z.string().min(1),
      signatureOrder: z.number().int(),
      signature: z.boolean().optional(),
    })
  ).min(1),
});

export type ExperienceInput = z.infer<typeof experienceSchema>;
export type ExperienceReorderInput = z.infer<typeof experienceReorderSchema>;
export type SignatureDishOrderInput = z.infer<typeof signatureDishOrderSchema>;
