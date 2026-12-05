import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { connectDb, disconnectDb } from "../config/db.js";
import { CategoryModel } from "../modules/categories/category.model.js";
import { EventModel } from "../modules/events/event.model.js";
import { ExperienceModel } from "../modules/experiences/experience.model.js";
import { ProductModel } from "../modules/products/product.model.js";
import { PromotionModel } from "../modules/promotions/promotion.model.js";
import { OrderModel } from "../modules/orders/order.model.js";
import { ExpenseModel } from "../modules/expenses/expense.model.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: path.resolve(__dirname, "../../.env") });
loadDotenv({ path: path.resolve(__dirname, "../../../../.env") });

function mapValue(value: string, mapping: Record<string, string>) {
  if (typeof value !== "string") return value;
  if (mapping[value]) return mapping[value];
  // Handle encoded/decoded mismatches.
  try {
    const decoded = decodeURIComponent(value);
    if (mapping[decoded]) return mapping[decoded];
    const encoded = "/media/" + encodeURIComponent(value.replace(/^\/media\//, ""));
    if (mapping[encoded]) return mapping[encoded];
  } catch {}
  return value;
}

function mapStringArray(arr: unknown, mapping: Record<string, string>) {
  if (!Array.isArray(arr)) return { changed: false, value: arr };
  let changed = false;
  const value = arr.map((v) => {
    if (typeof v !== "string") return v;
    const nv = mapValue(v, mapping);
    if (nv !== v) changed = true;
    return nv;
  });
  return { changed, value };
}

function mapStringField(obj: any, field: string, mapping: Record<string, string>) {
  const v = obj[field];
  if (typeof v !== "string") return false;
  const nv = mapValue(v, mapping);
  if (nv !== v) { obj[field] = nv; return true; }
  return false;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const mappingPath = path.resolve(__dirname, "../../../../tmp/cloudinary-media-map.json");
  const mapping = JSON.parse(await fs.readFile(mappingPath, "utf8")) as Record<string, string>;
  console.log(`Loaded ${Object.keys(mapping).length} media mappings${dryRun ? " (dry-run)" : ""}`);

  await connectDb();
  try {
    let total = 0;

    const products = await ProductModel.find({ images: { $exists: true, $ne: [] } });
    for (const doc of products) {
      const { changed, value } = mapStringArray((doc as any).images, mapping);
      if (changed) { (doc as any).images = value; if (!dryRun) await doc.save(); total++; console.log(`product ${doc.id}`); }
    }

    const categories = await CategoryModel.find({ image: { $type: "string" } });
    for (const doc of categories) {
      if (mapStringField(doc as any, "image", mapping)) { if (!dryRun) await doc.save(); total++; console.log(`category ${doc.id}`); }
    }

    const events = await EventModel.find({});
    for (const doc of events) {
      let changed = mapStringField(doc as any, "image", mapping);
      const imgs = mapStringArray((doc as any).images, mapping);
      if (imgs.changed) { (doc as any).images = imgs.value; changed = true; }
      if (changed) { if (!dryRun) await doc.save(); total++; console.log(`event ${doc.id}`); }
    }

    const experiences = await ExperienceModel.find({});
    for (const doc of experiences) {
      let changed = mapStringField(doc as any, "mainImage", mapping);
      changed = mapStringField(doc as any, "videoUrl", mapping) || changed;
      const gallery = mapStringArray((doc as any).galleryImages, mapping);
      if (gallery.changed) { (doc as any).galleryImages = gallery.value; changed = true; }
      if (changed) { if (!dryRun) await doc.save(); total++; console.log(`experience ${doc.id}`); }
    }

    const promotions = await PromotionModel.find({ bannerImage: { $type: "string" } });
    for (const doc of promotions) {
      if (mapStringField(doc as any, "bannerImage", mapping)) { if (!dryRun) await doc.save(); total++; console.log(`promotion ${doc.id}`); }
    }

    const orders = await OrderModel.find({ "items.image": { $type: "string" } });
    for (const doc of orders) {
      let changed = false;
      const items = (doc as any).items || [];
      for (const item of items) {
        if (typeof item.image === "string") {
          const nv = mapValue(item.image, mapping);
          if (nv !== item.image) { item.image = nv; changed = true; }
        }
      }
      if (changed) { (doc as any).markModified?.("items"); if (!dryRun) await doc.save(); total++; console.log(`order ${doc.id}`); }
    }

    const expenses = await ExpenseModel.find({ receiptUrl: { $type: "string" } });
    for (const doc of expenses) {
      if (mapStringField(doc as any, "receiptUrl", mapping)) { if (!dryRun) await doc.save(); total++; console.log(`expense ${doc.id}`); }
    }

    console.log(`${dryRun ? "Would update" : "Updated"} ${total} documents.`);
  } finally {
    await disconnectDb();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
