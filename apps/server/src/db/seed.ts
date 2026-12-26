import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { getDefaultCityLocation } from "@twiggy/shared";
import { db, pool } from "./index.js";
import { dishes, restaurants, users } from "./schema.js";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const datasetDir = path.resolve(__dirname, "../../../../twiggy_genie_v1");

async function seed() {
  const restaurantsPath = path.join(datasetDir, "restaurants.json");
  const dishesPath = path.join(datasetDir, "dishes.json");

  if (!fs.existsSync(restaurantsPath) || !fs.existsSync(dishesPath)) {
    throw new Error(`Dataset files not found in ${datasetDir}`);
  }

  const rawRestaurants: RawRestaurant[] = JSON.parse(fs.readFileSync(restaurantsPath, "utf8"));
  const rawDishes: RawDish[] = JSON.parse(fs.readFileSync(dishesPath, "utf8"));

  console.log(`[seed] Loading ${rawRestaurants.length} restaurants and ${rawDishes.length} dishes...`);

  const restaurantRows = rawRestaurants.map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.open_hours,
    isOpen: r.is_open,
    priceBand: r.price_band,
  }));

  await db
    .insert(restaurants)
    .values(restaurantRows)
    .onConflictDoNothing({ target: restaurants.id });

  const BATCH_SIZE = 250;
  for (let i = 0; i < rawDishes.length; i += BATCH_SIZE) {
    const batch = rawDishes.slice(i, i + BATCH_SIZE).map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens ?? [],
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    }));

    await db
      .insert(dishes)
      .values(batch)
      .onConflictDoNothing({ target: dishes.id });
  }

  // Create a default demo account for instant local/demo login
  const demoLoc = getDefaultCityLocation("Bengaluru");
  const demoHash = await bcrypt.hash("twiggy123", 10);
  await db
    .insert(users)
    .values({
      email: "demo@twiggy.app",
      passwordHash: demoHash,
      name: "Aarav (Demo)",
      city: demoLoc.city,
      address: demoLoc.defaultAddress,
      lat: demoLoc.lat,
      lng: demoLoc.lng,
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
      isEvalUser: false,
    })
    .onConflictDoNothing({ target: users.email });

  console.log("[seed] Done! Seeded 120 restaurants, 3,000 dishes, and demo@twiggy.app (password: twiggy123).");
}

seed()
  .catch((err) => {
    console.error("[seed] Failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
