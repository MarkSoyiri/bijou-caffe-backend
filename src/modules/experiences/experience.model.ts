import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";

export interface ExperienceDoc {
  title: string;
  slug: string;
  description: string | null;
  detailedDescription: string | null;
  mainImage: string | null;
  galleryImages: string[];
  videoUrl: string | null;
  displayOrder: number;
  published: boolean;
  archivedAt: Date | null;
  ctaLabel: string | null;
  ctaHref: string | null;
  associatedProductIds: Types.ObjectId[];
  eventId: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ExperienceDocument = HydratedDocument<ExperienceDoc>;

const experienceSchema = new Schema<ExperienceDoc>(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    description: { type: String, default: null, maxlength: 500 },
    detailedDescription: { type: String, default: null, maxlength: 4000 },
    mainImage: { type: String, default: null },
    galleryImages: { type: [String], default: [] },
    videoUrl: { type: String, default: null },
    displayOrder: { type: Number, default: 0, index: true },
    published: { type: Boolean, default: false, index: true },
    archivedAt: { type: Date, default: null, index: true },
    ctaLabel: { type: String, default: null, maxlength: 80 },
    ctaHref: { type: String, default: null, maxlength: 300 },
    associatedProductIds: { type: [Schema.Types.ObjectId], ref: "Product", default: [] },
    eventId: { type: Schema.Types.ObjectId, ref: "Event", default: null },
  },
  { timestamps: true }
);

export const ExperienceModel: Model<ExperienceDoc> =
  (mongoose.models.Experience as Model<ExperienceDoc>) ||
  mongoose.model<ExperienceDoc>("Experience", experienceSchema);
