import { connectDb, disconnectDb } from "../config/db.js";
import { EventModel } from "../modules/events/event.model.js";

async function main() {
  await connectDb();
  try {
    const slug = "tacos-tuesdays-overlay-banner";
    const existing = await EventModel.findOne({ slug });
    const payload = {
      title: "Taco Tuesday",
      slug,
      description: "Tuesdays just got tastier at Bijou Caffe.",
      fullDescription: "Join us every Tuesday for Taco Tuesday at Bijou Caffe.",
      category: "Food & Dining",
      image: "/media/tacotuesday_promo.jpg",
      images: [],
      enabled: true,
      status: "PUBLISHED",
      eventType: "ONE_TIME",
      showOnHomepage: true,
      showOnSignature: true,
      showAsPopup: true,
      showAsBanner: false,
      audience: "MENU_ONLY",
      popupStyle: "OVERLAY_BANNER_ALERT",
      ctaShowPill: true,
      ctaTargetType: "CATEGORY",
      ctaTargetValue: "quick-plates",
      ctaTheme: "GREEN",
      popupPriority: 1,
      displayFrequency: "ONCE_PER_DAY",
      displayDelaySeconds: 1,
      minIntervalMinutes: 0,
      reappearAfterDismiss: false,
      recurringDay: null,
      recurringDays: [],
      startDate: null,
      endDate: null,
      publishAt: null,
      unpublishAt: null,
      timezone: "Africa/Accra",
      startTime: null,
      endTime: null,
      ctaLabel: "ORDER NOW",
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
