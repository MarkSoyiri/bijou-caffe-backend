import { connectDb, disconnectDb } from "../config/db.js";
import { CategoryModel } from "../modules/categories/category.model.js";
import { ProductModel } from "../modules/products/product.model.js";

const m = (file: string) => `/media/${encodeURIComponent(file)}`;

type CatSeed = { name: string; slug: string; description: string | null; image: string | null; displayOrder: number; isActive: boolean };
type ProdSeed = {
  name: string; slug: string; categorySlug: string; description: string | null; image: string;
  pricePesewas: number; availability: "AVAILABLE" | "UNAVAILABLE"; featured: boolean; popular: boolean; signature: boolean; signatureOrder: number;
  customizationGroups: any[]; preparationNotes?: string | null;
};

const categories: CatSeed[] = [
  { name: "Main Plates", slug: "main-plates", description: "Hearty Bijou plates made to satisfy.", image: m("Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266.jpg"), displayOrder: 1, isActive: true },
  { name: "Quick Plates", slug: "quick-plates", description: "Fast favourites packed with flavour.", image: m("french_taco_meals.jpeg"), displayOrder: 2, isActive: true },
  { name: "Drinks", slug: "drinks", description: "Refreshing drinks to pair with your meal.", image: m("coke bottle.jpeg"), displayOrder: 3, isActive: true },
];

const mainDishExtras = {
  id: "main-dish-extras",
  name: "Main Dish Extras",
  type: "multiple",
  required: false,
  minSelections: 0,
  maxSelections: 4,
  options: [
    { id: "extra-omelette", label: "Extra Omelette", priceDeltaPesewas: 500, isAvailable: true },
    { id: "extra-chicken", label: "Extra Chicken", priceDeltaPesewas: 4000, isAvailable: true },
    { id: "extra-beef", label: "Extra Beef", priceDeltaPesewas: 3000, isAvailable: true },
    { id: "extra-plantain", label: "Extra Plantain", priceDeltaPesewas: 1000, isAvailable: true },
  ],
};

const chooseProtein = {
  id: "choose-protein",
  name: "Choose Protein",
  type: "single",
  required: true,
  minSelections: 1,
  maxSelections: 1,
  options: [
    { id: "beef", label: "Beef", priceDeltaPesewas: 0, isAvailable: true },
    { id: "chicken", label: "Chicken", priceDeltaPesewas: 0, isAvailable: true },
  ],
};

const chooseSize = {
  id: "choose-size",
  name: "Choose Size",
  type: "single",
  required: true,
  minSelections: 1,
  maxSelections: 1,
  options: [
    { id: "large", label: "Large", priceDeltaPesewas: 2200, isAvailable: true },
    { id: "regular", label: "Regular", priceDeltaPesewas: 0, isAvailable: true },
  ],
};

const frenchTacoExtras = {
  id: "french-taco-extras",
  name: "French Taco Extras",
  type: "multiple",
  required: false,
  minSelections: 0,
  maxSelections: 3,
  options: [
    { id: "extra-mayo-sauce", label: "Extra Mayo Sauce", priceDeltaPesewas: 500, isAvailable: true },
    { id: "extra-cheese", label: "Extra Cheese", priceDeltaPesewas: 2000, isAvailable: true },
    { id: "extra-fries", label: "Extra Fries", priceDeltaPesewas: 4000, isAvailable: true },
  ],
};

const loadedFriesExtras = {
  id: "loaded-fries-extras",
  name: "Loaded Fries Extras",
  type: "multiple",
  required: false,
  minSelections: 0,
  maxSelections: 4,
  options: [
    { id: "extra-cheese", label: "Extra Cheese", priceDeltaPesewas: 2000, isAvailable: true },
    { id: "extra-fries", label: "Extra Fries", priceDeltaPesewas: 4000, isAvailable: true },
    { id: "extra-chicken", label: "Extra Chicken", priceDeltaPesewas: 4000, isAvailable: true },
    { id: "extra-beef", label: "Extra Beef", priceDeltaPesewas: 3000, isAvailable: true },
  ],
};

const P = (name: string, slug: string, categorySlug: string, description: string | null, image: string, pricePesewas: number, opts: Partial<ProdSeed> = {}): ProdSeed => ({
  name, slug, categorySlug, description, image, pricePesewas,
  availability: "AVAILABLE", featured: false, popular: false, signature: false, signatureOrder: 0,
  customizationGroups: [], preparationNotes: null, ...opts,
});

const products: ProdSeed[] = [
  P("Sweet Potato Chips with Wings", "sweet-potato-chips-with-wings", "main-plates", null, m("sweet_potato_chips_n_wings.jpeg"), 10700, {
    customizationGroups: [mainDishExtras],
  }),
  P("Bijou Fried Rice", "bijou-fried-rice", "main-plates", "Fluffy stir-fried Rice, Chicken / Beef, Coleslaw & Green Chilli Sauce.", m("Fried rice hits different at Bijou. Dine in. Pick up. Or get it delivered.#bijou #kumasi.jpg"), 10700, {
    customizationGroups: [mainDishExtras, chooseProtein, chooseSize],
  }),
  P("Bijou Jollof Rice", "bijou-jollof-rice", "main-plates", "Rich and tasty jollof rice served with your choice of honey glazed chicken or beef.", m("Beef or chicken Or are you feeling like Sarkodie today\ud83d\ude09\ud83d\ude09#bijoujollof #food.jpg"), 10700, {
    customizationGroups: [mainDishExtras, chooseProtein, chooseSize],
  }),
  P("Spicy Yam Chops & Fried Plantain Combo", "spicy-yam-chops-fried-plantain-combo", "main-plates", "Fried Yam Chops, Fried Plantain served with Beef/Chicken, Green Chilli sauce and Ketchup.", m("spicy_yam_chops.jpeg"), 10700, {
    customizationGroups: [mainDishExtras, chooseProtein],
  }),

  P("French Taco Meal", "french-taco-meal", "quick-plates", "A toasted tortilla filled with your choice of seasoned chicken or beef, crispy fries, melted cheese and creamy signature sauce.", m("french_taco_meals.jpeg"), 10700, {
    popular: true,
    customizationGroups: [frenchTacoExtras, chooseProtein],
  }),
  P("Loaded Fries", "loaded-fries", "quick-plates", "Crispy fries topped with your choice of seasoned chicken or beef, melted cheese & mayo sauce.", m("loaded_fries.jpeg"), 13000, {
    popular: true,
    customizationGroups: [loadedFriesExtras, chooseProtein],
  }),

  P("Coke 300ml", "coke-300ml", "drinks", null, m("coke bottle.jpeg"), 1000),
  P("Can Coke", "can-coke", "drinks", null, m("can coke.jpeg"), 2000),
  P("Savanna Dry", "savanna-dry", "drinks", null, m("savanna.jpeg"), 4000, {
    preparationNotes: "Contains alcohol. Please enjoy responsibly. 18+ only.",
  }),
  P("Hunters", "hunters", "drinks", null, m("hunters.jpeg"), 4000, {
    preparationNotes: "Contains alcohol. Please enjoy responsibly. 18+ only.",
  }),
  P("Red Bull", "red-bull", "drinks", null, m("redbull.jpeg"), 4500),
  P("Heineken", "heineken", "drinks", null, m("heiniken.jpeg"), 3500, {
    preparationNotes: "Contains alcohol. Please enjoy responsibly. 18+ only.",
  }),
];

async function main() {
  await connectDb();
  try {
    const targetCatSlugs = new Set(categories.map(c => c.slug));
    const targetProdSlugs = new Set(products.map(p => p.slug));

    let catsCreated = 0, catsUpdated = 0, prodsCreated = 0, prodsUpdated = 0;

    for (const cat of categories) {
      const existing = await CategoryModel.findOne({ slug: cat.slug });
      await CategoryModel.updateOne({ slug: cat.slug }, { $set: cat }, { upsert: true });
      if (existing) catsUpdated++; else catsCreated++;
    }

    // Deactivate other active categories not in this Bolt menu
    const deactivatedCats = await CategoryModel.updateMany(
      { slug: { $nin: [...targetCatSlugs] }, isActive: true },
      { $set: { isActive: false } },
    );

    const catIdBySlug = new Map<string, string>();
    for (const c of await CategoryModel.find({ slug: { $in: [...targetCatSlugs] } }).lean()) {
      catIdBySlug.set(String((c as any).slug), String((c as any)._id));
    }

    for (const p of products) {
      const categoryId = catIdBySlug.get(p.categorySlug);
      if (!categoryId) { console.warn("Missing category for", p.slug); continue; }
      const doc = {
        name: p.name, slug: p.slug, description: p.description, categoryId,
        images: [p.image], pricePesewas: p.pricePesewas, availability: p.availability,
        featured: p.featured, popular: p.popular, signature: p.signature, signatureOrder: p.signatureOrder,
        customizationGroups: p.customizationGroups, preparationNotes: p.preparationNotes ?? null, isArchived: false,
      };
      const existing = await ProductModel.findOne({ slug: p.slug });
      await ProductModel.updateOne({ slug: p.slug }, { $set: doc }, { upsert: true });
      if (existing) prodsUpdated++; else prodsCreated++;
    }

    // Archive products not in this Bolt menu so storefront stays clean; preserve records for order history.
    const archivedProds = await ProductModel.updateMany(
      { slug: { $nin: [...targetProdSlugs] }, isArchived: { $ne: true } },
      { $set: { isArchived: true, availability: "UNAVAILABLE" } },
    );

    console.log(`Categories: ${catsCreated} created, ${catsUpdated} updated, ${deactivatedCats.modifiedCount} deactivated`);
    console.log(`Products: ${prodsCreated} created, ${prodsUpdated} updated, ${archivedProds.modifiedCount} archived`);
    console.log(`Active categories: ${await CategoryModel.countDocuments({ isActive: true })}`);
    console.log(`Active/non-archived products: ${await ProductModel.countDocuments({ isArchived: false })}`);
  } finally { await disconnectDb(); }
}

main().catch((err) => { console.error(err); process.exit(1); });
