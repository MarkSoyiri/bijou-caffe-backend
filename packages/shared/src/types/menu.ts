export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  image: string | null;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CustomizationOption = {
  id: string;
  label: string;
  priceDeltaPesewas: number;
  isAvailable: boolean;
};

export type CustomizationGroup = {
  id: string;
  name: string;
  type: "single" | "multiple";
  required: boolean;
  minSelections: number;
  maxSelections: number | null;
  options: CustomizationOption[];
};

export interface Product {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  categoryId: string;
  category?: Category | null;
  images: string[];
  pricePesewas: number;
  currency: "GHS";
  availability: "AVAILABLE" | "UNAVAILABLE";
  featured: boolean;
  popular: boolean;
  signature: boolean;
  signatureOrder: number;
  customizationGroups: CustomizationGroup[];
  preparationNotes: string | null;
  isArchived?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MenuPayload {
  categories: Category[];
  products: Product[];
}

export interface PaginatedProducts {
  items: Product[];
  total: number;
  page: number;
  limit: number;
}
