import { connectDb, disconnectDb } from "../config/db.js";
import { ExperienceModel } from "../modules/experiences/experience.model.js";
import { EventModel } from "../modules/events/event.model.js";
import { ProductModel } from "../modules/products/product.model.js";

async function main() {
  await connectDb();
  try {
    const [tacoEvent, gameEvent] = await Promise.all([
      EventModel.findOne({ $or: [{ slug: "taco-tuesday" }, { title: /taco/i }] }).lean(),
      EventModel.findOne({ $or: [{ slug: "games-night" }, { slug: "game-night-friday" }, { title: /game/i }] }).lean(),
    ]);
    const signatureProducts = await ProductModel.find({ signature: true, isArchived: { $ne: true } })
      .sort({ signatureOrder: 1, name: 1 })
      .select("_id")
      .lean();

    const defaults = [
      {
        title: "Signature Dining",
        slug: "signature-dining",
        description: "Standout plates, crafted with care and presented with the character of Bijou Caffe.",
        detailedDescription: "Discover the dishes that define Bijou. Each plate is prepared with intention and presented with the warmth and character of our kitchen.",
        mainImage: "https://res.cloudinary.com/cubiglnr/image/upload/v1796437994/bijou-caffe/site-media/signature-poster.jpg",
        galleryImages: [],
        videoUrl: "https://res.cloudinary.com/cubiglnr/video/upload/v1796437991/bijou-caffe/site-media/signature-hero.mp4",
        displayOrder: 0,
        published: true,
        archivedAt: null,
        ctaLabel: "Explore Signature Menu",
        ctaHref: "/menu",
        associatedProductIds: signatureProducts.map((p) => p._id),
        eventId: null,
      },
      {
        title: "Taco Tuesday",
        slug: "taco-tuesday",
        description: "Make Tuesdays more exciting with delicious tacos, great flavours and good company at Bijou Caffe.",
        detailedDescription: tacoEvent?.description || "Make Tuesdays more exciting with delicious tacos, great flavours and good company at Bijou Caffe.",
        mainImage: tacoEvent?.image || "https://res.cloudinary.com/cubiglnr/image/upload/v1796437996/bijou-caffe/site-media/tacotuesday-promo.jpg",
        galleryImages: [],
        videoUrl: null,
        displayOrder: 1,
        published: true,
        archivedAt: null,
        ctaLabel: tacoEvent?.ctaLabel || "Explore Tacos",
        ctaHref: tacoEvent?.ctaHref || "/menu?category=quick-plates",
        associatedProductIds: [],
        eventId: tacoEvent?._id ?? null,
      },
      {
        title: "Game Night Friday",
        slug: "game-night-friday",
        description: "Good food, great company and exciting games. Bring your friends and make it a night to remember at Bijou Caffe.",
        detailedDescription: gameEvent?.description || "Good food, great company and exciting games. Bring your friends and make it a night to remember at Bijou Caffe.",
        mainImage: gameEvent?.image || "https://res.cloudinary.com/cubiglnr/image/upload/v1796437978/bijou-caffe/site-media/gamenight.jpg",
        galleryImages: [],
        videoUrl: null,
        displayOrder: 2,
        published: true,
        archivedAt: null,
        ctaLabel: gameEvent?.ctaLabel || "Discover Games Night",
        ctaHref: gameEvent?.ctaHref || "/menu",
        associatedProductIds: [],
        eventId: gameEvent?._id ?? null,
      },
    ];

    for (const exp of defaults) {
      const existing = await ExperienceModel.findOne({ slug: exp.slug });
      if (existing) {
        console.log(`Experience exists, skipping: ${exp.slug}`);
        continue;
      }
      await ExperienceModel.create(exp);
      console.log(`Created experience: ${exp.slug}`);
    }

    console.log("Experience seed complete.");
  } finally {
    await disconnectDb();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
