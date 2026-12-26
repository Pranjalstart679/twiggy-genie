import { Router } from "express";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  evalTokenRequestSchema,
  getDefaultCityLocation,
  getMenuInputSchema,
  loginSchema,
  placeOrderInputSchema,
  searchRestaurantsInputSchema,
  signupSchema,
  updateCartItemInputSchema,
  updateProfileSchema,
} from "@twiggy/shared";
import { requireAuth } from "../middleware/auth.js";
import {
  createEvalUserAndToken,
  loginUser,
  sanitizeUserProfile,
  signupUser,
  updateUserProfile,
} from "../services/auth.js";
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getUserPreferences,
  listUserOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from "../services/commerce.js";
import { AppError } from "../services/errors.js";

export const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  res.json({ ok: true, service: "twiggy-genie-server", timestamp: new Date().toISOString() });
});

/**
 * REQUIRED HACKATHON CONTRACT:
 * POST /api/eval/token
 * Body: {"diet": "veg"|"jain"|"eggetarian"|"nonveg", "allergens": [...], "city": "...", "budget": 500}
 * Returns: {"token": "...", "user": {...}}
 */
apiRouter.post("/eval/token", async (req, res, next) => {
  try {
    const parsed = evalTokenRequestSchema.parse(req.body ?? {});
    const result = await createEvalUserAndToken(parsed);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// Auth
apiRouter.post("/auth/signup", async (req, res, next) => {
  try {
    const parsed = signupSchema.parse(req.body);
    const result = await signupUser(parsed);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

apiRouter.post("/auth/login", async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const result = await loginUser(parsed);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Profile & Preferences (G2)
apiRouter.get("/profile", requireAuth, (req, res) => {
  res.json({ user: sanitizeUserProfile(req.user!) });
});

apiRouter.patch("/profile", requireAuth, async (req, res, next) => {
  try {
    const parsed = updateProfileSchema.parse(req.body);
    const user = await updateUserProfile(req.user!.id, parsed);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

apiRouter.get("/preferences", requireAuth, async (req, res, next) => {
  try {
    const prefs = await getUserPreferences(req.user!);
    res.json(prefs);
  } catch (err) {
    next(err);
  }
});

// Bonus: Time-of-day + Open-Meteo Weather suggestions
apiRouter.get("/context/suggestions", requireAuth, async (req, res) => {
  const loc = getDefaultCityLocation(req.user!.city);
  // IST offset (+5:30)
  const nowIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const hour = nowIst.getUTCHours();

  let mealPeriod = "dinner";
  let timeSuggestions = ["North Indian thali", "Biryani", "Comfort curries"];
  if (hour >= 6 && hour < 11) {
    mealPeriod = "breakfast";
    timeSuggestions = ["Idli Sambar", "Masala Dosa", "Rava Upma"];
  } else if (hour >= 11 && hour < 16) {
    mealPeriod = "lunch";
    timeSuggestions = ["Light Jain meal", "South Indian lunch", "Biryani bowl"];
  } else if (hour >= 16 && hour < 19) {
    mealPeriod = "evening snacks";
    timeSuggestions = ["Street Food chaat", "Medu Vada", "Desserts"];
  } else if (hour >= 22 || hour < 6) {
    mealPeriod = "late night";
    timeSuggestions = ["Spicy Biryani", "Chinese noodles", "Desserts"];
  }

  let weather: { temp_c: number; condition: string; is_rainy: boolean } | null = null;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lng}&current=temperature_2m,weather_code`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (resp.ok) {
      const data = (await resp.json()) as {
        current?: { temperature_2m?: number; weather_code?: number };
      };
      const code = data.current?.weather_code ?? 0;
      const temp = Math.round(data.current?.temperature_2m ?? 26);
      const isRainy = code >= 51 && code <= 99;
      const condition = isRainy ? "rainy" : code >= 1 && code <= 3 ? "partly cloudy" : "clear";
      weather = { temp_c: temp, condition, is_rainy: isRainy };
    }
  } catch {
    weather = null;
  }

  const promptHint = weather?.is_rainy
    ? `It's ${weather.temp_c}°C and rainy in ${loc.city} (${mealPeriod}) — hot chai-time snacks, spicy curries, or crispy South Indian dishes hit the spot.`
    : weather
      ? `It's ${weather.temp_c}°C and ${weather.condition} in ${loc.city} (${mealPeriod}).`
      : `Good ${mealPeriod} in ${loc.city}!`;

  res.json({
    city: loc.city,
    meal_period: mealPeriod,
    weather,
    prompt_hint: promptHint,
    suggested_queries: timeSuggestions,
  });
});

// Commerce: Restaurants & Menus
apiRouter.get("/restaurants", requireAuth, async (req, res, next) => {
  try {
    const q = req.query;
    const parsed = searchRestaurantsInputSchema.parse({
      query: typeof q.query === "string" ? q.query : undefined,
      city: typeof q.city === "string" ? q.city : undefined,
      cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
      veg_only: q.veg_only === "true" ? true : undefined,
      jain_only: q.jain_only === "true" ? true : undefined,
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_rating: q.min_rating ? Number(q.min_rating) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      min_spice_level: q.min_spice_level ? Number(q.min_spice_level) : undefined,
      max_spice_level: q.max_spice_level ? Number(q.max_spice_level) : undefined,
      only_open: q.only_open === "false" ? false : true,
      limit: q.limit ? Number(q.limit) : 10,
    });
    const result = await searchRestaurants(req.user!, parsed);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

apiRouter.get("/restaurants/:id/menu", requireAuth, async (req, res, next) => {
  try {
    const q = req.query;
    const parsed = getMenuInputSchema.parse({
      restaurant_id: req.params.id,
      query: typeof q.query === "string" ? q.query : undefined,
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_spice_level: q.min_spice_level ? Number(q.min_spice_level) : undefined,
      max_spice_level: q.max_spice_level ? Number(q.max_spice_level) : undefined,
      only_safe: q.only_safe === "true",
    });
    const result = await getMenu(req.user!, parsed);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Cart
apiRouter.get("/cart", requireAuth, async (req, res, next) => {
  try {
    res.json(await viewCart(req.user!));
  } catch (err) {
    next(err);
  }
});

apiRouter.post("/cart/items", requireAuth, async (req, res, next) => {
  try {
    const parsed = addToCartInputSchema.parse(req.body);
    res.status(201).json(await addToCart(req.user!, parsed));
  } catch (err) {
    next(err);
  }
});

apiRouter.patch("/cart/items/:dishId", requireAuth, async (req, res, next) => {
  try {
    const parsed = updateCartItemInputSchema.parse({
      dish_id: req.params.dishId,
      quantity: req.body?.quantity,
    });
    res.json(await updateCartItem(req.user!, parsed));
  } catch (err) {
    next(err);
  }
});

apiRouter.delete("/cart", requireAuth, async (req, res, next) => {
  try {
    res.json(await clearCart(req.user!));
  } catch (err) {
    next(err);
  }
});

// Orders & Simulator
apiRouter.post("/orders/preview", requireAuth, async (req, res, next) => {
  try {
    res.json(await previewOrder(req.user!));
  } catch (err) {
    next(err);
  }
});

apiRouter.post("/orders", requireAuth, async (req, res, next) => {
  try {
    const parsed = placeOrderInputSchema.parse(req.body);
    res.status(201).json(await placeOrder(req.user!, parsed));
  } catch (err) {
    next(err);
  }
});

apiRouter.get("/orders", requireAuth, async (req, res, next) => {
  try {
    res.json({ orders: await listUserOrders(req.user!) });
  } catch (err) {
    next(err);
  }
});

apiRouter.get("/orders/:id", requireAuth, async (req, res, next) => {
  try {
    res.json(await trackOrder(req.user!, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

apiRouter.post("/orders/:id/cancel", requireAuth, async (req, res, next) => {
  try {
    const parsed = cancelOrderInputSchema.parse({
      order_id: req.params.id,
      reason: req.body?.reason,
    });
    res.json(await cancelOrder(req.user!, parsed));
  } catch (err) {
    next(err);
  }
});

// G3: Live SSE Order Tracking stream
apiRouter.get("/orders/:id/stream", requireAuth, async (req, res, next) => {
  try {
    const orderId = String(req.params.id);
    const initial = await trackOrder(req.user!, orderId);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    let lastStatus = initial.status;
    res.write(`event: order_update\ndata: ${JSON.stringify(initial)}\n\n`);

    if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
      res.end();
      return;
    }

    const interval = setInterval(async () => {
      try {
        const latest = await trackOrder(req.user!, orderId);
        if (latest.status !== lastStatus) {
          lastStatus = latest.status;
          res.write(`event: order_update\ndata: ${JSON.stringify(latest)}\n\n`);
        } else {
          res.write(`: heartbeat ${Date.now()}\n\n`);
        }
        if (latest.status === "DELIVERED" || latest.status === "CANCELLED") {
          clearInterval(interval);
          res.end();
        }
      } catch (err) {
        clearInterval(interval);
        if (err instanceof AppError) {
          res.write(`event: error\ndata: ${JSON.stringify(err.toJSON())}\n\n`);
        }
        res.end();
      }
    }, 3000);

    req.on("close", () => {
      clearInterval(interval);
    });
  } catch (err) {
    next(err);
  }
});
