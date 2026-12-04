import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export interface CustomizationOptionDoc {
  id: string;
  label: string;
  priceDeltaPesewas: number;
  isAvailable: boolean;
}

export interface CustomizationGroupDoc {
  id: string;
  name: string;
  type: "single" | "multiple";
  required: boolean;
  minSelections: number;
  maxSelections: number | null;
  options: CustomizationOptionDoc[];
}

export interface ProductDoc {
  name: string;
  slug: string;
  description: string | null;
  categoryId: Types.ObjectId;
  images: string[];
  pricePesewas: number;
  availability: "AVAILABLE" | "UNAVAILABLE";
  featured: boolean;
  popular: boolean;
  signature: boolean;
  signatureOrder: number;
  customizationGroups: CustomizationGroupDoc[];
  preparationNotes: string | null;
  isArchived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type ProductDocument = HydratedDocument<ProductDoc>;

const customizationOptionSchema = new Schema<CustomizationOptionDoc>(
  {
    id: { type: String, required: true },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    priceDeltaPesewas: { type: Number, required: true, min: 0, default: 0 },
    isAvailable: { type: Boolean, default: true },
  },
  { _id: false },
);

const customizationGroupSchema = new Schema<CustomizationGroupDoc>(
  {
    id: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    type: { type: String, enum: ["single", "multiple"], required: true },
    required: { type: Boolean, default: false },
    minSelections: { type: Number, default: 0, min: 0 },
    maxSelections: { type: Number, default: null },
    options: { type: [customizationOptionSchema], default: [] },
  },
  { _id: false },
);

const productSchema = new Schema<ProductDoc>(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    description: { type: String, default: null, maxlength: 2000 },
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", required: true, index: true },
    images: { type: [String], default: [] },
    pricePesewas: { type: Number, required: true, min: 0 },
    availability: { type: String, enum: ["AVAILABLE", "UNAVAILABLE"], default: "AVAILABLE", index: true },
    featured: { type: Boolean, default: false, index: true },
    popular: { type: Boolean, default: false, index: true },
    signature: { type: Boolean, default: false, index: true },
    signatureOrder: { type: Number, default: 0, index: true },
    customizationGroups: { type: [customizationGroupSchema], default: [] },
    preparationNotes: { type: String, default: null, maxlength: 500 },
    isArchived: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

productSchema.index({ name: "text", description: "text" });

export const ProductModel: Model<ProductDoc> =
  (mongoose.models.Product as Model<ProductDoc>) || mongoose.model<ProductDoc>("Product", productSchema);
