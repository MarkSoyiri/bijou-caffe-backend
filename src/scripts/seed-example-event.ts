import { connectDb, disconnectDb } from "../config/db.js";
import { EventModel } from "../modules/events/event.model.js";

async function main() {
  await connectDb();
  try {
    const slug = "tacos-tuesdays-popup";
    const existing = await EventModel.findOne({ slug });
    const payload = {
      title: "Tacos Tuesdays",
      slug,
      description: "Your Tuesdays just got tastier. Join us for our special taco experience at Bijou Caffe.",
      fullDescription: "Your Tuesdays just got tastier. Join us for our special taco experience at Bijou Caffe.",
      category: "Food & Dining",
      image: "https://res.cloudinary.com/cubiglnr/image/upload/v1796437996/bijou-caffe/site-media/tacotuesday-promo.jpg",
      images: [],
      enabled: true,
      status: "PUBLISHED",
      eventType: "RECURRING",
      showOnHomepage: true,
      showOnSignature: true,
      showAsPopup: true,
      showAsBanner: false,
      audience: "HOMEPAGE_ONLY",
      popupPriority: 100,
      displayFrequency: "EVERY_VISIT",
      displayDelaySeconds: 1,
      minIntervalMinutes: 0,
      reappearAfterDismiss: true,
      recurringDay: 2,
      recurringDays: [2],
      startDate: null,
      endDate: null,
      publishAt: null,
      unpublishAt: null,
      timezone: "Africa/Accra",
      startTime: null,
      endTime: null,
      ctaLabel: "Explore Tacos Tuesday",
      ctaHref: "/menu?category=quick-plates",
      ctaUrl: "/menu?category=quick-plates",
      location: "13 Adomaa Cres, Kumasi",
      featuredGames: [],
      reservationEnabled: false,
      promotion: null,
      displayOrder: 0,
      analytics: { impressions: 0, uniqueImpressions: 0, dismissals: 0, ctaClicks: 0 },
    } as any;

    if (existing) {
      await EventModel.updateOne({ _id: existing._id }, { $set: payload });
      console.log(`Updated example popup event: ${slug}`);
    } else {
      await EventModel.create(payload);
      console.log(`Created example popup event: ${slug}`);
    }
    console.log("Done. Open the storefront homepage to see the popup (clear bijou_promo_* storage if needed).");
  } finally {
    await disconnectDb();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
