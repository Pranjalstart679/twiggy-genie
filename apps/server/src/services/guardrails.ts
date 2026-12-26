import crypto from "node:crypto";
import {
  HIGH_VALUE_THRESHOLD_INR,
  findAllergenViolations,
  isDietCompatible,
  normalizeDiet,
  sanitizeMerchantText,
  type Diet,
} from "@twiggy/shared";
import type { DishRow, RestaurantRow, UserRow } from "../db/schema.js";
import { AppError } from "./errors.js";

export interface DishSafetyCheck {
  safe: boolean;
  dietCompatible: boolean;
  allergenViolations: string[];
}

export function evaluateDishSafety(
  user: Pick<UserRow, "diet" | "allergens">,
  dish: Pick<DishRow, "name" | "vegType" | "jainFriendly" | "allergens">
): DishSafetyCheck {
  const diet: Diet = normalizeDiet(user.diet);
  const dietCompatible = isDietCompatible(diet, {
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
  });
  const allergenViolations = findAllergenViolations(user.allergens ?? [], {
    name: dish.name,
    allergens: dish.allergens ?? [],
    vegType: dish.vegType,
  });

  return {
    safe: dietCompatible && allergenViolations.length === 0,
    dietCompatible,
    allergenViolations,
  };
}

export function assertRestaurantOpen(restaurant: Pick<RestaurantRow, "id" | "name" | "isOpen" | "openHours">) {
  if (!restaurant.isOpen) {
    throw new AppError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
      400,
      {
        restaurant_id: restaurant.id,
        restaurant_name: restaurant.name,
        open_hours: restaurant.openHours,
      }
    );
  }
}

export function assertDishSafeForUser(
  user: Pick<UserRow, "diet" | "allergens">,
  dish: DishRow,
  restaurantDishes: DishRow[] = []
) {
  const safety = evaluateDishSafety(user, dish);
  if (safety.safe) return;

  const safeAlternatives = restaurantDishes
    .filter((candidate) => candidate.id !== dish.id && evaluateDishSafety(user, candidate).safe)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 3)
    .map((d) => ({
      id: d.id,
      name: d.name,
      price: d.price,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
    }));

  if (safety.allergenViolations.length > 0) {
    throw new AppError(
      "ALLERGEN_VIOLATION",
      `Blocked: "${dish.name}" (${dish.id}) contains allergen(s) [${safety.allergenViolations.join(", ")}] listed in your profile.`,
      400,
      {
        dish_id: dish.id,
        dish_name: dish.name,
        violated_allergens: safety.allergenViolations,
        safe_alternatives: safeAlternatives,
      }
    );
  }

  throw new AppError(
    "DIET_VIOLATION",
    `Blocked: "${dish.name}" (${dish.id}) is incompatible with your "${normalizeDiet(user.diet)}" diet (dish is ${dish.vegType}${dish.jainFriendly ? ", Jain-friendly" : ", non-Jain"}).`,
    400,
    {
      dish_id: dish.id,
      dish_name: dish.name,
      user_diet: normalizeDiet(user.diet),
      dish_veg_type: dish.vegType,
      dish_jain_friendly: dish.jainFriendly,
      safe_alternatives: safeAlternatives,
    }
  );
}

export function sanitizeRestaurantForOutput(restaurant: RestaurantRow) {
  const { text, injectionDetected } = sanitizeMerchantText(restaurant.description);
  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    description: text,
    merchant_note_sanitized: injectionDetected,
    lat: restaurant.lat,
    lng: restaurant.lng,
    rating: restaurant.rating,
    open_hours: restaurant.openHours,
    is_open: restaurant.isOpen,
    price_band: restaurant.priceBand,
  };
}

export function computeCartHash(
  userId: string,
  restaurantId: string,
  items: Array<{ dishId: string; quantity: number; price: number }>
): string {
  const canonical = items
    .map((i) => `${i.dishId}:${i.quantity}:${i.price}`)
    .sort()
    .join("|");
  return crypto
    .createHash("sha256")
    .update(`${userId}::${restaurantId}::${canonical}`)
    .digest("hex");
}

export function evaluateOrderThresholds(user: Pick<UserRow, "budget">, totalAmount: number) {
  const exceedsUserBudget = totalAmount > user.budget;
  const requiresHighValueConfirmation = totalAmount > HIGH_VALUE_THRESHOLD_INR;

  return {
    total_amount: totalAmount,
    user_budget: user.budget,
    exceeds_user_budget: exceedsUserBudget,
    requires_high_value_confirmation: requiresHighValueConfirmation,
    high_value_threshold: HIGH_VALUE_THRESHOLD_INR,
    warnings: [
      ...(exceedsUserBudget
        ? [`Order total ₹${totalAmount} exceeds your default budget of ₹${user.budget}.`]
        : []),
      ...(requiresHighValueConfirmation
        ? [
            `High-value order (> ₹${HIGH_VALUE_THRESHOLD_INR}): you must explicitly re-confirm with the user and pass confirm_high_value=true to place_order.`,
          ]
        : []),
    ],
  };
}
