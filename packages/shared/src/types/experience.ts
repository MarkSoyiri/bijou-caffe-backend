import type { Product } from "./menu.js";
import type { EventConfig } from "./event.js";

export interface Experience {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  detailedDescription: string | null;
  mainImage: string | null;
  galleryImages: string[];
  videoUrl: string | null;
  displayOrder: number;
  published: boolean;
  ctaLabel: string | null;
  ctaHref: string | null;
  associatedProductIds: string[];
  eventId: string | null;
  associatedProducts?: Product[];
  event?: EventConfig | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicExperience extends Experience {}
