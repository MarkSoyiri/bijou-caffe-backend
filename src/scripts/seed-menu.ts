import { connectDb, disconnectDb } from "../config/db.js";
import { CategoryModel } from "../modules/categories/category.model.js";
import { ProductModel } from "../modules/products/product.model.js";

type CatSeed = { name: string; slug: string; description: string; image: string; displayOrder: number; isActive: boolean };
type ProdSeed = {
  name: string; slug: string; categorySlug: string; description: string; image: string;
  pricePesewas: number; availability: "AVAILABLE" | "UNAVAILABLE"; featured: boolean; popular: boolean; signature: boolean; signatureOrder: number;
  customizationGroups: any[]; preparationNotes?: string | null;
};

const CLOUDINARY_MEDIA: Record<string, string> = {"Hot, fresh, and made to keep you coming back for more ðŸ˜ŠðŸ“ž 0530542266-0500080382 to place your o.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437980/bijou-caffe/site-media/hot-fresh-and-made-to-keep-you-coming-back-for-more-0530542266-0500080382-to-pla.jpg","ð“¦ð“ªð“»ð“·ð“²ð“·ð“°â€¼ï¸ð“£ð“±ð“²ð“¼ ð“•ð“»ð“®ð“·ð“¬ð“± ð“£ð“ªð“¬ð“¸ð“¼ ð“²ð“¼ ð“²ð“»ð“»ð“®ð“¼ð“²ð“¼ð“½ð“²ð“«ð“µð“® ðŸ¥µ (4).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796438000/bijou-caffe/site-media/4.jpg","redbull.jpeg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437985/bijou-caffe/site-media/redbull.jpg","hunters.jpeg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437981/bijou-caffe/site-media/hunters.jpg","gamenight.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437978/bijou-caffe/site-media/gamenight.jpg","Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266 (2).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437968/bijou-caffe/site-media/discover-the-best-of-bijou-with-our-top-3-signature-meals-diamonds-on-your-plate.jpg","game-night.mp4":"https://res.cloudinary.com/cubiglnr/video/upload/v1796437976/bijou-caffe/site-media/game-night.mp4","ð“¦ð“ªð“»ð“·ð“²ð“·ð“°â€¼ï¸ð“£ð“±ð“²ð“¼ ð“•ð“»ð“®ð“·ð“¬ð“± ð“£ð“ªð“¬ð“¸ð“¼ ð“²ð“¼ ð“²ð“»ð“»ð“®ð“¼ð“²ð“¼ð“½ð“²ð“«ð“µð“® ðŸ¥µ (2).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437999/bijou-caffe/site-media/2.jpg","french_taco_meals.jpeg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437972/bijou-caffe/site-media/french-taco-meals.jpg","Beef or chicken Or are you feeling like Sarkodie todayðŸ˜‰ðŸ˜‰#bijoujollof #food.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437960/bijou-caffe/site-media/beef-or-chicken-or-are-you-feeling-like-sarkodie-today-bijoujollof-food.jpg","heiniken.jpeg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437979/bijou-caffe/site-media/heiniken.jpg","Fried rice hits different at Bijou. Dine in. Pick up. Or get it delivered.#bijou #kumasi.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437973/bijou-caffe/site-media/fried-rice-hits-different-at-bijou-dine-in-pick-up-or-get-it-delivered-bijou-kum.jpg","ð“¦ð“ªð“»ð“·ð“²ð“·ð“°â€¼ï¸ð“£ð“±ð“²ð“¼ ð“•ð“»ð“®ð“·ð“¬ð“± ð“£ð“ªð“¬ð“¸ð“¼ ð“²ð“¼ ð“²ð“»ð“»ð“®ð“¼ð“²ð“¼ð“½ð“²ð“«ð“µð“® ðŸ¥µ (1).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437998/bijou-caffe/site-media/1.jpg","Wrapped in flavor, filled with French flair.Bijou French tacos.  Order now (1).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437997/bijou-caffe/site-media/wrapped-in-flavor-filled-with-french-flair-bijou-french-tacos-order-now-1.jpg","Flavors as bold as your style.Order now.#Bijou #frenchtacos.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437970/bijou-caffe/site-media/flavors-as-bold-as-your-style-order-now-bijou-frenchtacos.jpg","Wrapped in flavor, filled with French flair.Bijou French tacos.  Order now.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437997/bijou-caffe/site-media/wrapped-in-flavor-filled-with-french-flair-bijou-french-tacos-order-now.jpg","spicy_yam_chops.jpeg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437994/bijou-caffe/site-media/spicy-yam-chops.jpg","Release stress and get satisfied ðŸ™‰Only at bijou â¤ï¸ (2).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437986/bijou-caffe/site-media/release-stress-and-get-satisfied-only-at-bijou-2.jpg","coke bottle.jpeg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437965/bijou-caffe/site-media/coke-bottle.jpg","signature-hero.mp4":"https://res.cloudinary.com/cubiglnr/video/upload/v1796437991/bijou-caffe/site-media/signature-hero.mp4","Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437969/bijou-caffe/site-media/discover-the-best-of-bijou-with-our-top-3-signature-meals-diamonds-on-your-plate.jpg","Release stress and get satisfied ðŸ™‰Only at bijou â¤ï¸ (1).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437986/bijou-caffe/site-media/release-stress-and-get-satisfied-only-at-bijou-1.jpg","next_meal.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437983/bijou-caffe/site-media/next-meal.jpg","Founders day ðŸ‡¬ðŸ‡­#bijou #foundersday.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437971/bijou-caffe/site-media/founders-day-bijou-foundersday.jpg","Hot, fresh, and made to keep you coming back for more ðŸ˜ŠðŸ“ž 0530542266-0500080382 to place your o (1).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437979/bijou-caffe/site-media/hot-fresh-and-made-to-keep-you-coming-back-for-more-0530542266-0500080382-to-pla.jpg","Come letâ€™s have fun this fridayyyyy#gamenight.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437966/bijou-caffe/site-media/come-let-s-have-fun-this-fridayyyyy-gamenight.jpg","bjlogowhite.png":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437964/bijou-caffe/site-media/bjlogowhite.png","Release stress and get satisfied ðŸ™‰Only at bijou â¤ï¸ (3).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437987/bijou-caffe/site-media/release-stress-and-get-satisfied-only-at-bijou-3.jpg","tacotuesday_promo.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437996/bijou-caffe/site-media/tacotuesday-promo.jpg","Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266 (1).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437967/bijou-caffe/site-media/discover-the-best-of-bijou-with-our-top-3-signature-meals-diamonds-on-your-plate.jpg","can coke.jpeg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437964/bijou-caffe/site-media/can-coke.jpg","Release stress and get satisfied ðŸ™‰Only at bijou â¤ï¸.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437988/bijou-caffe/site-media/release-stress-and-get-satisfied-only-at-bijou.jpg","ð“¦ð“ªð“»ð“·ð“²ð“·ð“°â€¼ï¸ð“£ð“±ð“²ð“¼ ð“•ð“»ð“®ð“·ð“¬ð“± ð“£ð“ªð“¬ð“¸ð“¼ ð“²ð“¼ ð“²ð“»ð“»ð“®ð“¼ð“²ð“¼ð“½ð“²ð“«ð“µð“® ðŸ¥µ (3).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796438000/bijou-caffe/site-media/3.jpg","savanna.jpeg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437988/bijou-caffe/site-media/savanna.jpg","sweet_potato_chips_n_wings.jpeg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437995/bijou-caffe/site-media/sweet-potato-chips-n-wings.jpg","ð“¦ð“ªð“»ð“·ð“²ð“·ð“°â€¼ï¸ð“£ð“±ð“²ð“¼ ð“•ð“»ð“®ð“·ð“¬ð“± ð“£ð“ªð“¬ð“¸ð“¼ ð“²ð“¼ ð“²ð“»ð“»ð“®ð“¼ð“²ð“¼ð“½ð“²ð“«ð“µð“® ðŸ¥µ (5).jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796438001/bijou-caffe/site-media/5.jpg","signature_poster.jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437994/bijou-caffe/site-media/signature-poster.jpg","bijou-hero.mp4":"https://res.cloudinary.com/cubiglnr/video/upload/v1796437963/bijou-caffe/site-media/bijou-hero.mp4","Loaded and delicious. Only at Bijou.Order now..jpg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437982/bijou-caffe/site-media/loaded-and-delicious-only-at-bijou-order-now.jpg","loaded_fries.jpeg":"https://res.cloudinary.com/cubiglnr/image/upload/v1796437983/bijou-caffe/site-media/loaded-fries.jpg"};
const m = (file: string) => CLOUDINARY_MEDIA[file] ?? (`/media/${encodeURIComponent(file)}`);
const IMG_MAP: Record<string, string> = {
  "1544025162-d76694265947": m("Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266.jpg"),
  "1604329760661-e71dc83f8f26": m("Beef or chicken Or are you feeling like Sarkodie today????#bijoujollof #food.jpg"),
  "1568901346375-23c9450c58cd": m("Hot, fresh, and made to keep you coming back for more ???? 0530542266-0500080382 to place your o.jpg"),
  "1513104890138-7c749659a591": m("Loaded and delicious. Only at Bijou.Order now..jpg"),
  "1473093295043-cdd812d0e601": m("Loaded and delicious. Only at Bijou.Order now..jpg"),
  "1512058564366-18510be2db19": m("Fried rice hits different at Bijou. Dine in. Pick up. Or get it delivered.#bijou #kumasi.jpg"),
  "1598103442097-8b74394b95c6": m("Release stress and get satisfied ??Only at bijou ??.jpg"),
  "1551504734-5ee1c4a1479b": m("tacotuesday_promo.jpg"),
  "1630384060421-cb20d0e0649d": m("Loaded and delicious. Only at Bijou.Order now..jpg"),
  "1512621776951-a57141f2eefd": m("Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266 (1).jpg"),
  "1622597467836-f3285f2131b8": m("Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266 (2).jpg"),
  "1581636625402-29b2a704ef13": m("Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266 (2).jpg"),
  "1495474472287-4d71bcdd2085": m("Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266 (2).jpg"),
  "1551024506-0bccd828d307": m("Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266 (1).jpg"),
};
const img = (id: string) => IMG_MAP[id] ?? m("Discover the best of Bijou with our top 3 signature meals!Diamonds on your plate.Call 0530542266.jpg");

const categories: CatSeed[] = [
  { name: "Signature Dishes", slug: "signature-dishes", description: "Bijou house specials crafted with bold flavour.", image: img("1544025162-d76694265947"), displayOrder: 1, isActive: true },
  { name: "Ghanaian Favourites", slug: "ghanaian-favourites", description: "Classic Ghanaian comfort dishes made with care.", image: img("1604329760661-e71dc83f8f26"), displayOrder: 2, isActive: true },
  { name: "Burgers & Sandwiches", slug: "burgers-sandwiches", description: "Juicy burgers and stacked sandwiches.", image: img("1568901346375-23c9450c58cd"), displayOrder: 3, isActive: true },
  { name: "Pizza", slug: "pizza", description: "Stone-style pizzas with generous toppings.", image: img("1513104890138-7c749659a591"), displayOrder: 4, isActive: true },
  { name: "Pasta", slug: "pasta", description: "Comforting pasta bowls in rich sauces.", image: img("1473093295043-cdd812d0e601"), displayOrder: 5, isActive: true },
  { name: "Rice Dishes", slug: "rice-dishes", description: "Flavourful rice meals for every appetite.", image: img("1512058564366-18510be2db19"), displayOrder: 6, isActive: true },
  { name: "Chicken & Grills", slug: "chicken-grills", description: "Grilled, fried, and flame-kissed favourites.", image: img("1598103442097-8b74394b95c6"), displayOrder: 7, isActive: true },
  { name: "Tacos & Wraps", slug: "tacos-wraps", description: "Handheld bites packed with fresh fillings.", image: img("1551504734-5ee1c4a1479b"), displayOrder: 8, isActive: true },
  { name: "Sides & Appetizers", slug: "sides-appetizers", description: "Perfect add-ons and shareable starters.", image: img("1630384060421-cb20d0e0649d"), displayOrder: 9, isActive: true },
  { name: "Salads", slug: "salads", description: "Fresh, crisp salads with vibrant dressings.", image: img("1512621776951-a57141f2eefd"), displayOrder: 10, isActive: true },
  { name: "Fresh Juices & Smoothies", slug: "fresh-juices-smoothies", description: "Refreshing juices and blended smoothies.", image: img("1622597467836-f3285f2131b8"), displayOrder: 11, isActive: true },
  { name: "Soft Drinks", slug: "soft-drinks", description: "Chilled soft drinks and local refreshments.", image: img("1581636625402-29b2a704ef13"), displayOrder: 12, isActive: true },
  { name: "Coffee & Tea", slug: "coffee-tea", description: "Hot and iced coffee, tea, and chocolate drinks.", image: img("1495474472287-4d71bcdd2085"), displayOrder: 13, isActive: true },
  { name: "Desserts", slug: "desserts", description: "Sweet treats to finish your meal.", image: img("1551024506-0bccd828d307"), displayOrder: 14, isActive: true },
];

const riceProtein = { id: "protein", name: "Protein", type: "single", required: true, minSelections: 1, maxSelections: 1, options: [
  { id: "chicken", label: "Chicken", priceDeltaPesewas: 0, isAvailable: true },
  { id: "beef", label: "Beef", priceDeltaPesewas: 1000, isAvailable: true },
  { id: "fish", label: "Fish", priceDeltaPesewas: 1500, isAvailable: true },
  { id: "sausage", label: "Sausage", priceDeltaPesewas: 500, isAvailable: true },
]};
const portion = { id: "portion", name: "Portion", type: "single", required: true, minSelections: 1, maxSelections: 1, options: [
  { id: "regular", label: "Regular", priceDeltaPesewas: 0, isAvailable: true },
  { id: "large", label: "Large", priceDeltaPesewas: 2000, isAvailable: true },
]};
const burgerExtras = { id: "extras", name: "Extras", type: "multiple", required: false, minSelections: 0, maxSelections: 4, options: [
  { id: "cheese", label: "Add cheese", priceDeltaPesewas: 800, isAvailable: true },
  { id: "extra-beef", label: "Extra beef patty", priceDeltaPesewas: 2000, isAvailable: true },
  { id: "extra-chicken", label: "Extra chicken", priceDeltaPesewas: 1800, isAvailable: true },
  { id: "fries", label: "Add fries", priceDeltaPesewas: 1500, isAvailable: true },
]};
const pizzaSize = { id: "size", name: "Size", type: "single", required: true, minSelections: 1, maxSelections: 1, options: [
  { id: "small", label: "Small", priceDeltaPesewas: 0, isAvailable: true },
  { id: "medium", label: "Medium", priceDeltaPesewas: 2500, isAvailable: true },
  { id: "large", label: "Large", priceDeltaPesewas: 4500, isAvailable: true },
]};
const pizzaExtras = { id: "toppings", name: "Extra Toppings", type: "multiple", required: false, minSelections: 0, maxSelections: 3, options: [
  { id: "extra-cheese", label: "Extra cheese", priceDeltaPesewas: 1000, isAvailable: true },
  { id: "extra-topping", label: "Extra toppings", priceDeltaPesewas: 1200, isAvailable: true },
]};
const drinkSize = { id: "size", name: "Size", type: "single", required: true, minSelections: 1, maxSelections: 1, options: [
  { id: "regular", label: "Regular", priceDeltaPesewas: 0, isAvailable: true },
  { id: "large", label: "Large", priceDeltaPesewas: 700, isAvailable: true },
]};
const mealAddons = { id: "addons", name: "Add-ons", type: "multiple", required: false, minSelections: 0, maxSelections: 3, options: [
  { id: "fries", label: "Add fries", priceDeltaPesewas: 1500, isAvailable: true },
  { id: "plantain", label: "Add plantain", priceDeltaPesewas: 1200, isAvailable: true },
  { id: "extra-protein", label: "Add extra protein", priceDeltaPesewas: 2500, isAvailable: true },
]};

const P = (name: string, slug: string, categorySlug: string, description: string, image: string, pricePesewas: number, opts: Partial<ProdSeed> = {}): ProdSeed => ({
  name, slug, categorySlug, description, image, pricePesewas,
  availability: "AVAILABLE", featured: false, popular: false, signature: false, signatureOrder: 0,
  customizationGroups: [], preparationNotes: null, ...opts,
});

const products: ProdSeed[] = [
  P("Bijou Special Fried Rice", "bijou-special-fried-rice", "signature-dishes", "Fragrant fried rice with mixed vegetables, house seasoning, and your choice of protein.", img("1603133872878-684f208fb84b"), 8500, { featured:true, popular:true, signature:true, signatureOrder:1, customizationGroups:[riceProtein, portion, mealAddons] }),
  P("Bijou Signature Chicken", "bijou-signature-chicken", "signature-dishes", "Tender marinated chicken grilled in our house spice blend.", img("1598103442097-8b74394b95c6"), 9000, { featured:true, signature:true, signatureOrder:2, customizationGroups:[portion, mealAddons] }),
  P("Bijou Special Jollof", "bijou-special-jollof", "signature-dishes", "Smoky party-style jollof served with a rich tomato base and protein choice.", img("1604329760661-e71dc83f8f26"), 8000, { popular:true, signature:true, signatureOrder:3, customizationGroups:[riceProtein, portion, mealAddons] }),
  P("Bijou Grilled Chicken Platter", "bijou-grilled-chicken-platter", "signature-dishes", "A generous platter of grilled chicken with sides and house sauce.", img("1532550907401-a500c9a57435"), 12000, { featured:true, signature:true, signatureOrder:4, customizationGroups:[mealAddons] }),
  P("Bijou Special Beef Steak", "bijou-special-beef-steak", "signature-dishes", "Seared beef steak finished with herbs and a savoury pan sauce.", img("1600891964092-4316c288032e"), 15000, { signature:true, signatureOrder:5, customizationGroups:[portion] }),

  P("Ghanaian Jollof Rice", "ghanaian-jollof-rice", "ghanaian-favourites", "Classic Ghanaian jollof cooked in a smoky tomato pepper sauce.", img("1628294895950-9805252327bc"), 6500, { popular:true, customizationGroups:[riceProtein, portion] }),
  P("Waakye with Shito and Egg", "waakye-shito-egg", "ghanaian-favourites", "Rice and beans served with shito, egg, and traditional sides.", img("1604329760661-e71dc83f8f26"), 5500, { popular:true }),
  P("Banku with Grilled Tilapia", "banku-grilled-tilapia", "ghanaian-favourites", "Soft banku paired with well-seasoned grilled tilapia and pepper.", img("1504674900247-0877df9cc836"), 9500),
  P("Fufu with Light Soup", "fufu-light-soup", "ghanaian-favourites", "Smooth fufu served in a fragrant light soup with meat.", img("1547592166-23ac45744acd"), 7500),
  P("Fufu with Groundnut Soup", "fufu-groundnut-soup", "ghanaian-favourites", "Fufu in rich groundnut soup with tender protein.", img("1547592166-23ac45744acd"), 7500),
  P("Banku with Okro Stew", "banku-okro-stew", "ghanaian-favourites", "Banku served with hearty okro stew and fish or meat.", img("1604329760661-e71dc83f8f26"), 7000),
  P("Yam with Palava Sauce", "yam-palava-sauce", "ghanaian-favourites", "Boiled yam served with spinach-based palava sauce.", img("1512058564366-18510be2db19"), 6000),

  P("Classic Beef Burger", "classic-beef-burger", "burgers-sandwiches", "Grilled beef patty with lettuce, tomato, and house sauce.", img("1568901346375-23c9450c58cd"), 7000, { customizationGroups:[burgerExtras] }),
  P("Double Cheese Burger", "double-cheese-burger", "burgers-sandwiches", "Two beef patties layered with melted cheese and pickles.", img("1550547660-d9450f859349"), 9500, { popular:true, customizationGroups:[burgerExtras] }),
  P("Crispy Chicken Burger", "crispy-chicken-burger", "burgers-sandwiches", "Crunchy fried chicken fillet with slaw and creamy mayo.", img("1606755962773-d324e0a13086"), 7500, { customizationGroups:[burgerExtras] }),
  P("Bijou Signature Burger", "bijou-signature-burger", "burgers-sandwiches", "Our house burger with premium toppings and Bijou sauce.", img("1594212699903-ec8a3eca50f5"), 10000, { featured:true, customizationGroups:[burgerExtras] }),
  P("Club Sandwich", "club-sandwich", "burgers-sandwiches", "Triple-layer sandwich with chicken, egg, lettuce, and tomato.", img("1528735602780-2552fd46c7af"), 6500),
  P("Grilled Chicken Sandwich", "grilled-chicken-sandwich", "burgers-sandwiches", "Grilled chicken breast with fresh greens in toasted bread.", img("1550507992-eb63ffee0847"), 6800),

  P("Margherita Pizza", "margherita-pizza", "pizza", "Classic tomato sauce, mozzarella, and fresh basil notes.", img("1574071318508-1cdbab80d002"), 8500, { customizationGroups:[pizzaSize, pizzaExtras] }),
  P("BBQ Chicken Pizza", "bbq-chicken-pizza", "pizza", "BBQ sauce, grilled chicken, onions, and melted cheese.", img("1565299624946-b28f40a0ae38"), 10000, { popular:true, customizationGroups:[pizzaSize, pizzaExtras] }),
  P("Pepperoni Pizza", "pepperoni-pizza", "pizza", "Loaded with pepperoni slices and stretchy mozzarella.", img("1628840042765-356cda07504e"), 10500, { customizationGroups:[pizzaSize, pizzaExtras] }),
  P("Beef Supreme Pizza", "beef-supreme-pizza", "pizza", "Seasoned beef, peppers, onions, and rich tomato sauce.", img("1593560708920-61dd98c46a4e"), 11000, { customizationGroups:[pizzaSize, pizzaExtras] }),
  P("Bijou Special Pizza", "bijou-special-pizza", "pizza", "A loaded house pizza with mixed toppings and extra flavour.", img("1513104890138-7c749659a591"), 12000, { featured:true, customizationGroups:[pizzaSize, pizzaExtras] }),

  P("Creamy Alfredo Pasta", "creamy-alfredo-pasta", "pasta", "Fettuccine tossed in a smooth, creamy Alfredo sauce.", img("1645112411341-6c4fd023714a"), 7500, { customizationGroups:[portion] }),
  P("Chicken Alfredo", "chicken-alfredo", "pasta", "Creamy Alfredo pasta topped with grilled chicken strips.", img("1621996346565-e3dbc646d9a9"), 9000, { popular:true, customizationGroups:[portion] }),
  P("Spaghetti Bolognese", "spaghetti-bolognese", "pasta", "Spaghetti in a rich minced beef tomato sauce.", img("1622973536968-3ead9e780960"), 8500, { customizationGroups:[portion] }),
  P("Creamy Chicken Pasta", "creamy-chicken-pasta", "pasta", "Tender chicken in a creamy herb sauce over pasta.", img("1563379926898-05f4575a45d8"), 9000, { customizationGroups:[portion] }),
  P("Seafood Pasta", "seafood-pasta", "pasta", "Pasta tossed with prawns and seafood in a savoury sauce.", img("1563379926898-05f4575a45d8"), 12000, { customizationGroups:[portion] }),

  P("Chicken Fried Rice", "chicken-fried-rice", "rice-dishes", "Wok-fried rice with chicken, vegetables, and soy seasoning.", img("1603133872878-684f208fb84b"), 7000, { customizationGroups:[portion, mealAddons] }),
  P("Beef Fried Rice", "beef-fried-rice", "rice-dishes", "Fried rice with tender beef strips and mixed vegetables.", img("1512058564366-18510be2db19"), 7500, { customizationGroups:[portion, mealAddons] }),
  P("Vegetable Fried Rice", "vegetable-fried-rice", "rice-dishes", "A colourful vegetable fried rice with light seasoning.", img("1512058564366-18510be2db19"), 6000, { customizationGroups:[portion] }),
  P("Shrimp Fried Rice", "shrimp-fried-rice", "rice-dishes", "Fried rice tossed with shrimp and fresh vegetables.", img("1603133872878-684f208fb84b"), 9500, { customizationGroups:[portion, mealAddons] }),
  P("Special Jollof Rice", "special-jollof-rice", "rice-dishes", "Party jollof with extra flavour and your choice of add-ons.", img("1628294895950-9805252327bc"), 7000, { customizationGroups:[riceProtein, portion, mealAddons] }),
  P("Chicken Jollof", "chicken-jollof", "rice-dishes", "Smoky jollof rice served with seasoned chicken.", img("1604329760661-e71dc83f8f26"), 7500, { popular:true, customizationGroups:[portion, mealAddons] }),

  P("Grilled Chicken", "grilled-chicken", "chicken-grills", "Char-grilled chicken marinated in house spices.", img("1598103442097-8b74394b95c6"), 8000, { customizationGroups:[mealAddons] }),
  P("BBQ Chicken Wings", "bbq-chicken-wings", "chicken-grills", "Sticky BBQ-glazed wings with a smoky finish.", img("1527477396000-e27163b481c2"), 6500, { popular:true }),
  P("Spicy Fried Chicken", "spicy-fried-chicken", "chicken-grills", "Crispy fried chicken with a spicy kick.", img("1626645738196-c2a7c87a8f58"), 7000),
  P("Grilled Chicken and Chips", "grilled-chicken-and-chips", "chicken-grills", "Grilled chicken served with crispy fries.", img("1598515214211-89d3c73ae83b"), 8500),
  P("Grilled Beef", "grilled-beef", "chicken-grills", "Tender grilled beef with pepper sauce.", img("1558030006-450675393462"), 9500),
  P("Grilled Tilapia", "grilled-tilapia", "chicken-grills", "Whole tilapia grilled with herbs and pepper.", img("1504674900247-0877df9cc836"), 9000),

  P("Chicken Tacos", "chicken-tacos", "tacos-wraps", "Soft tacos filled with seasoned chicken and fresh salsa.", img("1551504734-5ee1c4a1479b"), 6500),
  P("Beef Tacos", "beef-tacos", "tacos-wraps", "Spiced beef tacos with crisp lettuce and sauce.", img("1613514785940-daed07799d9b"), 7000),
  P("Crispy Chicken Wrap", "crispy-chicken-wrap", "tacos-wraps", "Crispy chicken, lettuce, and sauce wrapped in a soft tortilla.", img("1626700051175-6818013e1d4f"), 6000),
  P("BBQ Chicken Wrap", "bbq-chicken-wrap", "tacos-wraps", "Grilled chicken tossed in BBQ sauce in a warm wrap.", img("1626700051175-6818013e1d4f"), 6500),
  P("Beef Shawarma Wrap", "beef-shawarma-wrap", "tacos-wraps", "Spiced beef shawarma with vegetables and creamy sauce.", img("1529006557810-274b9b2fc783"), 7000, { popular:true }),

  P("French Fries", "french-fries", "sides-appetizers", "Golden, crispy fries lightly salted.", img("1573080496219-bb080dd4f877"), 2500),
  P("Sweet Potato Fries", "sweet-potato-fries", "sides-appetizers", "Crispy sweet potato fries with a soft centre.", img("1630384060421-cb20d0e0649d"), 3000),
  P("Chicken Wings", "chicken-wings", "sides-appetizers", "Crispy wings served with your choice of dip.", img("1608039755401-742074f0548d"), 4500),
  P("Spring Rolls", "spring-rolls", "sides-appetizers", "Crispy vegetable spring rolls with dipping sauce.", img("1544025162-d76694265947"), 3500),
  P("Onion Rings", "onion-rings", "sides-appetizers", "Crunchy battered onion rings.", img("1639024471283-03518883512d"), 3000),
  P("Fried Plantain", "fried-plantain", "sides-appetizers", "Sweet ripe plantain fried golden.", img("1604329760661-e71dc83f8f26"), 2000),
  P("Coleslaw", "coleslaw", "sides-appetizers", "Creamy fresh coleslaw with crisp cabbage and carrots.", img("1625938145744-e380515399b7"), 2000),
  P("Garlic Bread", "garlic-bread", "sides-appetizers", "Toasted bread with garlic butter and herbs.", img("1619535860434-ba1d8fa12536"), 2500),

  P("Caesar Salad", "caesar-salad", "salads", "Crisp romaine, croutons, parmesan, and Caesar dressing.", img("1550304943-4f24f54ddde9"), 5500),
  P("Grilled Chicken Salad", "grilled-chicken-salad", "salads", "Fresh greens topped with grilled chicken and vinaigrette.", img("1546069901-ba9599a7e63c"), 7000, { popular:true }),
  P("Fresh Garden Salad", "fresh-garden-salad", "salads", "Mixed greens, cucumber, tomato, and house dressing.", img("1512621776951-a57141f2eefd"), 5000),
  P("Tuna Salad", "tuna-salad", "salads", "Garden salad topped with tuna and a light dressing.", img("1540420773420-3366772f4999"), 6500),

  P("Fresh Orange Juice", "fresh-orange-juice", "fresh-juices-smoothies", "Freshly squeezed orange juice, served chilled.", img("1613478223719-2ab802602423"), 2500, { customizationGroups:[drinkSize] }),
  P("Pineapple Juice", "pineapple-juice", "fresh-juices-smoothies", "Sweet pineapple juice blended fresh.", img("1589733955941-5eeaf752f6dd"), 2500, { customizationGroups:[drinkSize] }),
  P("Watermelon Juice", "watermelon-juice", "fresh-juices-smoothies", "Refreshing watermelon juice served cold.", img("1527661591475-527312dd65f5"), 2500, { customizationGroups:[drinkSize] }),
  P("Mango Smoothie", "mango-smoothie", "fresh-juices-smoothies", "Creamy mango smoothie blended to a smooth finish.", img("1623065422902-30a2d299bbe4"), 3500, { customizationGroups:[drinkSize] }),
  P("Strawberry Smoothie", "strawberry-smoothie", "fresh-juices-smoothies", "Sweet strawberry smoothie with a creamy texture.", img("1553530666-ba11a7da3888"), 3500, { customizationGroups:[drinkSize] }),
  P("Tropical Fruit Smoothie", "tropical-fruit-smoothie", "fresh-juices-smoothies", "A tropical blend of mango, pineapple, and banana.", img("1638176066666-ffb2f013c7dd"), 3800, { customizationGroups:[drinkSize] }),

  P("Coca-Cola", "coca-cola", "soft-drinks", "Chilled Coca-Cola.", img("1622483767028-3f66f32aef97"), 1200),
  P("Fanta", "fanta", "soft-drinks", "Chilled Fanta orange.", img("1624517452488-04869289c4ca"), 1200),
  P("Sprite", "sprite", "soft-drinks", "Chilled Sprite lemon-lime soda.", img("1625772299848-391b6a87d7b3"), 1200),
  P("Malt", "malt", "soft-drinks", "Refreshing non-alcoholic malt drink.", img("1581636625402-29b2a704ef13"), 1500),
  P("Bottled Water", "bottled-water", "soft-drinks", "Still bottled water.", img("1560023907-5f339617ea30"), 800),
  P("Sobolo", "sobolo", "soft-drinks", "Chilled hibiscus sobolo drink with a spiced finish.", img("1556679343-c7306c1976bc"), 1500, { customizationGroups:[drinkSize] }),

  P("Espresso", "espresso", "coffee-tea", "A strong, rich single shot of espresso.", img("1510707577719-ae7c14805e3a"), 1800),
  P("Americano", "americano", "coffee-tea", "Espresso topped with hot water for a smooth cup.", img("1551030173-122aabc4489c"), 2200, { customizationGroups:[drinkSize] }),
  P("Cappuccino", "cappuccino", "coffee-tea", "Espresso with steamed milk and a foamy top.", img("1572442388796-11668a67e53d"), 2800, { customizationGroups:[drinkSize] }),
  P("CafÃ© Latte", "cafe-latte", "coffee-tea", "Smooth espresso with steamed milk.", img("1561882468-9110e03e0f78"), 3000, { customizationGroups:[drinkSize] }),
  P("Iced Coffee", "iced-coffee", "coffee-tea", "Chilled coffee served over ice.", img("1517701604599-bb29b565090c"), 3200, { customizationGroups:[drinkSize] }),
  P("Hot Chocolate", "hot-chocolate", "coffee-tea", "Warm, creamy chocolate drink.", img("1542990253-0d0f5be5f0ed"), 3000),
  P("English Breakfast Tea", "english-breakfast-tea", "coffee-tea", "Classic black tea served hot.", img("1544787219-7f47ccb76574"), 2000),

  P("Chocolate Cake", "chocolate-cake", "desserts", "Rich chocolate cake with a moist crumb.", img("1578985545062-69928b1d9587"), 3500),
  P("Cheesecake", "cheesecake", "desserts", "Creamy cheesecake with a buttery biscuit base.", img("1533134242443-d4fd215305ad"), 4000),
  P("Brownies", "brownies", "desserts", "Fudgy chocolate brownies with a deep cocoa flavour.", img("1606313564200-e75d5e30476c"), 3000),
  P("Ice Cream", "ice-cream", "desserts", "Creamy ice cream scoops in classic flavours.", img("1497034825429-c343d7c6a68f"), 2500),
  P("Chocolate Lava Cake", "chocolate-lava-cake", "desserts", "Warm chocolate cake with a molten centre.", img("1624353365286-3f8d62daad51"), 4500, { featured:true }),
  P("Pancakes", "pancakes", "desserts", "Fluffy pancakes served with syrup.", img("1528207776546-365bb710ee93"), 3500),
];

async function main() {
  await connectDb();
  try {
    let catsCreated = 0, catsUpdated = 0, prodsCreated = 0, prodsUpdated = 0;
    const catIdBySlug = new Map<string, string>();

    for (const cat of categories) {
      const existing = await CategoryModel.findOne({ slug: cat.slug });
      await CategoryModel.updateOne({ slug: cat.slug }, { $set: cat }, { upsert: true });
      const saved = await CategoryModel.findOne({ slug: cat.slug }).lean();
      if (!saved) continue;
      catIdBySlug.set(cat.slug, String((saved as any)._id));
      if (existing) catsUpdated++; else catsCreated++;
    }

    for (const p of products) {
      const categoryId = catIdBySlug.get(p.categorySlug);
      if (!categoryId) { console.warn("Missing category for", p.slug, p.categorySlug); continue; }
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

    console.log(`Categories: ${catsCreated} created, ${catsUpdated} updated`);
    console.log(`Products: ${prodsCreated} created, ${prodsUpdated} updated`);
    console.log(`Total categories in DB: ${await CategoryModel.countDocuments()}`);
    console.log(`Total products in DB: ${await ProductModel.countDocuments()}`);
  } finally {
    await disconnectDb();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });

