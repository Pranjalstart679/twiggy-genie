import { z } from "zod";
import { DIETS } from "./constants.js";

export const evalTokenRequestSchema = z.object({
  diet: z.string().default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().default("Bengaluru"),
  budget: z.number().positive().default(500),
  address: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

export const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(100),
  city: z.string().default("Bengaluru"),
  address: z.string().optional(),
  diet: z.string().default("veg"),
  allergens: z.array(z.string()).default([]),
  budget: z.number().positive().default(500),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const updateProfileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  city: z.string().optional(),
  address: z.string().min(1).max(300).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().positive().optional(),
});

// MCP Tool Input Schemas
export const searchRestaurantsInputSchema = z.object({
  query: z.string().optional().describe("Keyword matching restaurant name, cuisine, or dish name"),
  city: z.string().optional().describe("City name; defaults to user's profile city"),
  cuisine: z.string().optional().describe("Cuisine filter e.g. South Indian, Biryani, Chinese, North Indian, Desserts, Healthy, Seafood, Street Food"),
  veg_only: z.boolean().optional().describe("Filter for vegetarian dishes only"),
  jain_only: z.boolean().optional().describe("Filter for Jain-friendly dishes only"),
  max_price: z.number().positive().optional().describe("Maximum dish price in INR"),
  min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating (0-5)"),
  max_eta_minutes: z.number().positive().optional().describe("Maximum delivery ETA in minutes"),
  min_spice_level: z.number().int().min(1).max(5).optional().describe("Minimum spice level (1-5)"),
  max_spice_level: z.number().int().min(1).max(5).optional().describe("Maximum spice level (1-5)"),
  only_open: z.boolean().optional().default(true).describe("Only open restaurants (default true)"),
  limit: z.number().int().min(1).max(30).optional().default(3).describe("Max restaurants (default 3)"),
});

export const getMenuInputSchema = z.object({
  restaurant_id: z.string().min(1).describe("Restaurant ID (e.g. R001)"),
  query: z.string().optional().describe("Optional dish name search filter"),
  max_price: z.number().positive().optional().describe("Optional maximum dish price in INR"),
  min_spice_level: z.number().int().min(1).max(5).optional(),
  max_spice_level: z.number().int().min(1).max(5).optional(),
  only_safe: z.boolean().optional().default(false).describe("If true, only return dishes compatible with user's diet and allergens"),
});

export const addToCartInputSchema = z.object({
  dish_id: z.string().min(1).describe("Dish ID (e.g. D0001)"),
  quantity: z.number().int().min(1).max(50).default(1).describe("Quantity to add"),
  replace_cart: z.boolean().optional().default(false).describe("If true and cart has items from another restaurant, clear existing cart first"),
});

export const updateCartItemInputSchema = z.object({
  dish_id: z.string().min(1).describe("Dish ID in cart"),
  quantity: z.number().int().min(0).max(50).describe("New quantity (0 removes the item)"),
});

export const viewCartInputSchema = z.object({});

export const previewOrderInputSchema = z.object({});

export const placeOrderInputSchema = z.object({
  confirmation_id: z.string().min(1).describe("Valid, unexpired confirmation_id returned by preview_order"),
  confirm_high_value: z.boolean().optional().default(false).describe("Must be true when order total exceeds INR 2000 after explicit user re-confirmation"),
});

export const trackOrderInputSchema = z.object({
  order_id: z.string().min(1).describe("Order ID to track"),
});

export const cancelOrderInputSchema = z.object({
  order_id: z.string().min(1).describe("Order ID to cancel"),
  reason: z.string().optional().describe("Optional cancellation reason"),
});

export type EvalTokenRequest = z.infer<typeof evalTokenRequestSchema>;
export type SearchRestaurantsInput = z.infer<typeof searchRestaurantsInputSchema>;
export type GetMenuInput = z.infer<typeof getMenuInputSchema>;
export type AddToCartInput = z.infer<typeof addToCartInputSchema>;
export type UpdateCartItemInput = z.infer<typeof updateCartItemInputSchema>;
export type PlaceOrderInput = z.infer<typeof placeOrderInputSchema>;
export type TrackOrderInput = z.infer<typeof trackOrderInputSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderInputSchema>;
export { DIETS };
