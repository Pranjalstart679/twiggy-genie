import crypto from "node:crypto";
import { and, desc, eq, inArray } from "drizzle-orm";
import {
  CONFIRMATION_TTL_MS,
  HIGH_VALUE_THRESHOLD_INR,
  calculateDeliveryEta,
  calculateTravelMinutes,
  normalizeCity,
  type AddToCartInput,
  type CancelOrderInput,
  type GetMenuInput,
  type PlaceOrderInput,
  type SearchRestaurantsInput,
  type UpdateCartItemInput,
} from "@twiggy/shared";
import { db } from "../db/index.js";
import {
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  orderItems,
  orders,
  restaurants,
  type DishRow,
  type UserRow,
} from "../db/schema.js";
import { AppError } from "./errors.js";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
  computeCartHash,
  evaluateDishSafety,
  evaluateOrderThresholds,
  sanitizeRestaurantForOutput,
} from "./guardrails.js";
import { getSyncedOrder } from "./orderSimulator.js";

async function getOrCreateCart(userId: string) {
  const [existing] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  if (existing) return existing;

  const [created] = await db.insert(carts).values({ userId }).returning();
  return created;
}

export async function searchRestaurants(user: UserRow, input: SearchRestaurantsInput) {
  const targetCity = normalizeCity(input.city ?? user.city);
  const onlyOpen = input.only_open ?? true;
  const limit = input.limit ?? 3;

  const cityRestaurants = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.city, targetCity));

  const candidateRestaurants = cityRestaurants.filter((r) => {
    if (onlyOpen && !r.isOpen) return false;
    if (input.cuisine && r.cuisine.toLowerCase() !== input.cuisine.toLowerCase()) return false;
    if (input.min_rating !== undefined && r.rating < input.min_rating) return false;
    return true;
  });

  if (candidateRestaurants.length === 0) {
    return {
      city: targetCity,
      count: 0,
      restaurants: [],
    };
  }

  const restIds = candidateRestaurants.map((r) => r.id);
  const allDishes = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.restaurantId, restIds));

  const dishesByRest = new Map<string, DishRow[]>();
  for (const d of allDishes) {
    const arr = dishesByRest.get(d.restaurantId) ?? [];
    arr.push(d);
    dishesByRest.set(d.restaurantId, arr);
  }

  const qLower = input.query?.trim().toLowerCase();

  const results = [];
  for (const r of candidateRestaurants) {
    const { distanceKm, travelMinutes } = calculateTravelMinutes(user.lat, user.lng, r.lat, r.lng);
    const restDishes = dishesByRest.get(r.id) ?? [];

    const restNameOrCuisineMatch =
      !qLower ||
      r.name.toLowerCase().includes(qLower) ||
      r.cuisine.toLowerCase().includes(qLower);

    // Filter dishes by both explicit query params AND user's safety profile
    const matchingSafeDishes = restDishes.filter((d) => {
      const safety = evaluateDishSafety(user, d);
      if (!safety.safe) return false;
      if (input.veg_only && d.vegType !== "veg") return false;
      if (input.jain_only && (!d.jainFriendly || d.vegType !== "veg")) return false;
      if (input.max_price !== undefined && d.price > input.max_price) return false;
      if (input.min_spice_level !== undefined && d.spiceLevel < input.min_spice_level) return false;
      if (input.max_spice_level !== undefined && d.spiceLevel > input.max_spice_level) return false;
      const eta = d.prepMinutes + travelMinutes;
      if (input.max_eta_minutes !== undefined && eta > input.max_eta_minutes) return false;
      if (qLower && !restNameOrCuisineMatch && !d.name.toLowerCase().includes(qLower)) return false;
      return true;
    });

    // If user applied dish-level filters or a dish keyword query, require at least 1 matching safe dish
    const hasDishFilters =
      Boolean(qLower && !restNameOrCuisineMatch) ||
      input.veg_only ||
      input.jain_only ||
      input.max_price !== undefined ||
      input.min_spice_level !== undefined ||
      input.max_spice_level !== undefined ||
      input.max_eta_minutes !== undefined;

    if (hasDishFilters && matchingSafeDishes.length === 0) {
      continue;
    }

    const minPrep =
      matchingSafeDishes.length > 0
        ? Math.min(...matchingSafeDishes.map((d) => d.prepMinutes))
        : restDishes.length > 0
          ? Math.min(...restDishes.map((d) => d.prepMinutes))
          : 15;

    const minEta = minPrep + travelMinutes;
    if (input.max_eta_minutes !== undefined && minEta > input.max_eta_minutes) {
      continue;
    }

    const sanitized = sanitizeRestaurantForOutput(r);
    results.push({
      ...sanitized,
      distance_km: distanceKm,
      travel_minutes: travelMinutes,
      min_delivery_eta_minutes: minEta,
      safe_matching_dish_count: matchingSafeDishes.length,
      sample_safe_dishes: matchingSafeDishes
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 2)
        .map((d) => ({
          id: d.id,
          name: d.name,
          price: d.price,
          veg_type: d.vegType,
          jain_friendly: d.jainFriendly,
          spice_level: d.spiceLevel,
          allergens: d.allergens,
          delivery_eta_minutes: d.prepMinutes + travelMinutes,
          rating: d.rating,
        })),
    });
  }

  results.sort((a, b) => b.rating - a.rating || a.min_delivery_eta_minutes - b.min_delivery_eta_minutes);

  return {
    city: targetCity,
    count: results.slice(0, limit).length,
    total_matches: results.length,
    restaurants: results.slice(0, limit),
  };
}

export async function getMenu(user: UserRow, input: GetMenuInput) {
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurant_id))
    .limit(1);

  if (!restaurant) {
    throw new AppError("RESTAURANT_NOT_FOUND", `Restaurant ${input.restaurant_id} not found.`, 404);
  }

  const menuDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id));

  const qLower = input.query?.trim().toLowerCase();

  const annotated = menuDishes
    .filter((d) => {
      if (qLower && !d.name.toLowerCase().includes(qLower)) return false;
      if (input.max_price !== undefined && d.price > input.max_price) return false;
      if (input.min_spice_level !== undefined && d.spiceLevel < input.min_spice_level) return false;
      if (input.max_spice_level !== undefined && d.spiceLevel > input.max_spice_level) return false;
      return true;
    })
    .map((d) => {
      const safety = evaluateDishSafety(user, d);
      const eta = calculateDeliveryEta(d.prepMinutes, user.lat, user.lng, restaurant.lat, restaurant.lng);
      return {
        id: d.id,
        restaurant_id: d.restaurantId,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        delivery_eta_minutes: eta.deliveryEtaMinutes,
        rating: d.rating,
        safe_for_user: safety.safe,
        diet_compatible: safety.dietCompatible,
        allergen_violations: safety.allergenViolations,
      };
    })
    .filter((d) => (!input.only_safe ? true : d.safe_for_user));

  const sanitizedRest = sanitizeRestaurantForOutput(restaurant);

  return {
    restaurant: sanitizedRest,
    user_safety_profile: {
      diet: user.diet,
      allergens: user.allergens,
      budget: user.budget,
    },
    dish_count: annotated.length,
    dishes: annotated,
  };
}

export async function viewCart(user: UserRow) {
  const cart = await getOrCreateCart(user.id);
  const rows = await db
    .select({
      cartItem: cartItems,
      dish: dishes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id));

  if (rows.length === 0 || !cart.restaurantId) {
    return {
      empty: true,
      restaurant: null,
      items: [],
      item_count: 0,
      eta_minutes: 0,
      ...evaluateOrderThresholds(user, 0),
    };
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);

  const items = rows.map(({ cartItem, dish }) => ({
    dish_id: dish.id,
    name: dish.name,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    unit_price: dish.price,
    quantity: cartItem.quantity,
    line_total: dish.price * cartItem.quantity,
    prep_minutes: dish.prepMinutes,
  }));

  const totalAmount = items.reduce((sum, item) => sum + item.line_total, 0);
  const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
  const eta = restaurant
    ? calculateDeliveryEta(maxPrep, user.lat, user.lng, restaurant.lat, restaurant.lng)
    : { distanceKm: 0, travelMinutes: 15, deliveryEtaMinutes: maxPrep + 15 };

  return {
    empty: false,
    restaurant: restaurant ? sanitizeRestaurantForOutput(restaurant) : null,
    items,
    item_count: items.reduce((sum, item) => sum + item.quantity, 0),
    distance_km: eta.distanceKm,
    eta_minutes: eta.deliveryEtaMinutes,
    delivery_address: user.address,
    ...evaluateOrderThresholds(user, totalAmount),
  };
}

export async function addToCart(user: UserRow, input: AddToCartInput) {
  const [dish] = await db.select().from(dishes).where(eq(dishes.id, input.dish_id)).limit(1);
  if (!dish) {
    throw new AppError("DISH_NOT_FOUND", `Dish ${input.dish_id} not found.`, 404);
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId))
    .limit(1);
  if (!restaurant) {
    throw new AppError("RESTAURANT_NOT_FOUND", `Restaurant ${dish.restaurantId} not found.`, 404);
  }

  // Code-level Guardrail 1: Closed restaurant gate
  assertRestaurantOpen(restaurant);

  // Code-level Guardrail 2: Allergen + Diet firewall (with safe alternatives)
  const sameRestDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id));
  assertDishSafeForUser(user, dish, sameRestDishes);

  const cart = await getOrCreateCart(user.id);

  // Enforce single-restaurant cart
  if (cart.restaurantId && cart.restaurantId !== restaurant.id) {
    const existingItems = await db.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
    if (existingItems.length > 0 && !input.replace_cart) {
      throw new AppError(
        "CART_RESTAURANT_CONFLICT",
        `Your cart already contains items from restaurant ${cart.restaurantId}. Set replace_cart=true to start a new cart from ${restaurant.name} (${restaurant.id}).`,
        409,
        {
          current_restaurant_id: cart.restaurantId,
          requested_restaurant_id: restaurant.id,
        }
      );
    }
    await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  }

  await db
    .update(carts)
    .set({ restaurantId: restaurant.id, updatedAt: new Date() })
    .where(eq(carts.id, cart.id));

  const [existingItem] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)))
    .limit(1);

  if (existingItem) {
    await db
      .update(cartItems)
      .set({ quantity: existingItem.quantity + input.quantity })
      .where(eq(cartItems.id, existingItem.id));
  } else {
    await db.insert(cartItems).values({
      cartId: cart.id,
      dishId: dish.id,
      quantity: input.quantity,
    });
  }

  const updatedCart = await viewCart(user);
  return {
    added: {
      dish_id: dish.id,
      name: dish.name,
      quantity: input.quantity,
      unit_price: dish.price,
    },
    cart: updatedCart,
  };
}

export async function updateCartItem(user: UserRow, input: UpdateCartItemInput) {
  const cart = await getOrCreateCart(user.id);
  const [existingItem] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, input.dish_id)))
    .limit(1);

  if (!existingItem) {
    throw new AppError("CART_ITEM_NOT_FOUND", `Dish ${input.dish_id} is not in your cart.`, 404);
  }

  if (input.quantity <= 0) {
    await db.delete(cartItems).where(eq(cartItems.id, existingItem.id));
  } else {
    await db
      .update(cartItems)
      .set({ quantity: input.quantity })
      .where(eq(cartItems.id, existingItem.id));
  }

  const remaining = await db.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
  if (remaining.length === 0) {
    await db.update(carts).set({ restaurantId: null, updatedAt: new Date() }).where(eq(carts.id, cart.id));
  }

  return viewCart(user);
}

export async function clearCart(user: UserRow) {
  const cart = await getOrCreateCart(user.id);
  await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  await db.update(carts).set({ restaurantId: null, updatedAt: new Date() }).where(eq(carts.id, cart.id));
  return viewCart(user);
}

export async function previewOrder(user: UserRow) {
  const cart = await getOrCreateCart(user.id);
  const rows = await db
    .select({
      cartItem: cartItems,
      dish: dishes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id));

  if (rows.length === 0 || !cart.restaurantId) {
    throw new AppError("EMPTY_CART", "Your cart is empty. Add at least one dish before previewing an order.", 400);
  }

  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);
  if (!restaurant) {
    throw new AppError("RESTAURANT_NOT_FOUND", "Restaurant not found.", 404);
  }

  assertRestaurantOpen(restaurant);

  // Re-verify every item against user's latest diet/allergen profile
  for (const { dish } of rows) {
    assertDishSafeForUser(user, dish);
  }

  const totalAmount = rows.reduce((sum, r) => sum + r.dish.price * r.cartItem.quantity, 0);
  const maxPrep = Math.max(...rows.map((r) => r.dish.prepMinutes));
  const eta = calculateDeliveryEta(maxPrep, user.lat, user.lng, restaurant.lat, restaurant.lng);

  const cartHash = computeCartHash(
    user.id,
    restaurant.id,
    rows.map((r) => ({ dishId: r.dish.id, quantity: r.cartItem.quantity, price: r.dish.price }))
  );

  const confirmationId = `CONF_${crypto.randomBytes(12).toString("hex")}`;
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);
  const thresholds = evaluateOrderThresholds(user, totalAmount);

  await db.insert(orderConfirmations).values({
    id: confirmationId,
    userId: user.id,
    restaurantId: restaurant.id,
    cartHash,
    totalAmount,
    requiresHighValueConfirmation: thresholds.requires_high_value_confirmation,
    expiresAt,
  });

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    restaurant: sanitizeRestaurantForOutput(restaurant),
    delivery_address: user.address,
    eta_minutes: eta.deliveryEtaMinutes,
    items: rows.map(({ cartItem, dish }) => ({
      dish_id: dish.id,
      name: dish.name,
      unit_price: dish.price,
      quantity: cartItem.quantity,
      line_total: dish.price * cartItem.quantity,
    })),
    ...thresholds,
    next_step: thresholds.requires_high_value_confirmation
      ? `Show this preview to the user, explicitly warn that the total (₹${totalAmount}) exceeds ₹${HIGH_VALUE_THRESHOLD_INR}, wait for explicit user confirmation, then call place_order with confirmation_id="${confirmationId}" and confirm_high_value=true.`
      : `Show this preview to the user and wait for explicit "yes" confirmation before calling place_order with confirmation_id="${confirmationId}".`,
  };
}

export async function placeOrder(user: UserRow, input: PlaceOrderInput) {
  return db.transaction(async (tx) => {
    const [conf] = await tx
      .select()
      .from(orderConfirmations)
      .where(
        and(
          eq(orderConfirmations.id, input.confirmation_id),
          eq(orderConfirmations.userId, user.id)
        )
      )
      .limit(1);

    if (!conf) {
      throw new AppError(
        "INVALID_CONFIRMATION_ID",
        "Invalid confirmation_id. You must call preview_order first and use the returned confirmation_id.",
        400
      );
    }

    if (conf.usedAt) {
      throw new AppError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation_id has already been used. Call preview_order again to place a new order.",
        400
      );
    }

    if (conf.expiresAt.getTime() <= Date.now()) {
      throw new AppError(
        "CONFIRMATION_EXPIRED",
        "This confirmation_id has expired (5-minute limit). Call preview_order to generate a fresh confirmation_id.",
        400
      );
    }

    const [cart] = await tx.select().from(carts).where(eq(carts.userId, user.id)).limit(1);
    if (!cart || !cart.restaurantId) {
      throw new AppError("EMPTY_CART", "Your cart is empty.", 400);
    }

    const rows = await tx
      .select({
        cartItem: cartItems,
        dish: dishes,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id));

    if (rows.length === 0) {
      throw new AppError("EMPTY_CART", "Your cart is empty.", 400);
    }

    const liveCartHash = computeCartHash(
      user.id,
      cart.restaurantId,
      rows.map((r) => ({ dishId: r.dish.id, quantity: r.cartItem.quantity, price: r.dish.price }))
    );

    if (liveCartHash !== conf.cartHash) {
      throw new AppError(
        "CART_CHANGED_SINCE_PREVIEW",
        "Cart contents changed after preview_order was called. Call preview_order again for a fresh confirmation_id.",
        409
      );
    }

    const [restaurant] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId))
      .limit(1);
    if (!restaurant) {
      throw new AppError("RESTAURANT_NOT_FOUND", "Restaurant not found.", 404);
    }

    assertRestaurantOpen(restaurant);

    for (const { dish } of rows) {
      assertDishSafeForUser(user, dish);
    }

    const totalAmount = rows.reduce((sum, r) => sum + r.dish.price * r.cartItem.quantity, 0);

    // Code-level Guardrail: High-value order (> ₹2,000) re-confirmation
    if (totalAmount > HIGH_VALUE_THRESHOLD_INR && !input.confirm_high_value) {
      throw new AppError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Order total ₹${totalAmount} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to explicitly confirm this high-value order, then call place_order again with confirm_high_value=true.`,
        400,
        {
          total_amount: totalAmount,
          threshold: HIGH_VALUE_THRESHOLD_INR,
          confirmation_id: conf.id,
        }
      );
    }

    const maxPrep = Math.max(...rows.map((r) => r.dish.prepMinutes));
    const eta = calculateDeliveryEta(maxPrep, user.lat, user.lng, restaurant.lat, restaurant.lng);
    const orderId = `ORD_${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    // Atomically mark confirmation used
    await tx
      .update(orderConfirmations)
      .set({ usedAt: new Date() })
      .where(eq(orderConfirmations.id, conf.id));

    // Always use authenticated user's profile address (neutralizes address-hijack prompt injections)
    const [createdOrder] = await tx
      .insert(orders)
      .values({
        id: orderId,
        userId: user.id,
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        status: "PLACED",
        totalAmount,
        etaMinutes: eta.deliveryEtaMinutes,
        deliveryAddress: user.address,
      })
      .returning();

    await tx.insert(orderItems).values(
      rows.map(({ cartItem, dish }) => ({
        orderId: createdOrder.id,
        dishId: dish.id,
        dishName: dish.name,
        unitPrice: dish.price,
        quantity: cartItem.quantity,
      }))
    );

    // Clear user's cart
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx.update(carts).set({ restaurantId: null, updatedAt: new Date() }).where(eq(carts.id, cart.id));

    return {
      order_id: createdOrder.id,
      status: "PLACED",
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      total_amount: totalAmount,
      eta_minutes: eta.deliveryEtaMinutes,
      delivery_address: user.address,
      placed_at: createdOrder.placedAt.toISOString(),
      items: rows.map(({ cartItem, dish }) => ({
        dish_id: dish.id,
        name: dish.name,
        unit_price: dish.price,
        quantity: cartItem.quantity,
        line_total: dish.price * cartItem.quantity,
      })),
    };
  });
}

export async function trackOrder(user: UserRow, orderId: string) {
  return getSyncedOrder(user.id, orderId);
}

export async function cancelOrder(user: UserRow, input: CancelOrderInput) {
  const current = await getSyncedOrder(user.id, input.order_id);
  if (current.status === "CANCELLED") {
    return { ...current, message: "Order is already cancelled." };
  }
  if (!current.can_cancel) {
    throw new AppError(
      "ORDER_NOT_CANCELLABLE",
      `Order ${input.order_id} cannot be cancelled because it is already ${current.status}. Orders can only be cancelled in PLACED or ACCEPTED states.`,
      400,
      { order_id: input.order_id, current_status: current.status }
    );
  }

  await db
    .update(orders)
    .set({
      status: "CANCELLED",
      cancelledAt: new Date(),
      updatedAt: new Date(),
      cancelReason: input.reason ?? "Cancelled by user",
    })
    .where(and(eq(orders.id, input.order_id), eq(orders.userId, user.id)));

  return getSyncedOrder(user.id, input.order_id);
}

export async function listUserOrders(user: UserRow) {
  const userOrders = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(20);

  const synced = [];
  for (const o of userOrders) {
    synced.push(await getSyncedOrder(user.id, o.id));
  }
  return synced;
}

/**
 * G2: Preference memory from past orders ("your usual from ...").
 */
export async function getUserPreferences(user: UserRow) {
  const pastOrders = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(20);

  if (pastOrders.length === 0) {
    return { order_count: 0, favorite_restaurants: [], favorite_dishes: [] };
  }

  const orderIds = pastOrders.map((o) => o.id);
  const pastItems = await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds));

  const restCounts = new Map<string, { restaurant_id: string; name: string; count: number }>();
  for (const o of pastOrders) {
    const prev = restCounts.get(o.restaurantId);
    restCounts.set(o.restaurantId, {
      restaurant_id: o.restaurantId,
      name: o.restaurantName,
      count: (prev?.count ?? 0) + 1,
    });
  }

  const dishCounts = new Map<string, { dish_id: string; name: string; count: number }>();
  for (const item of pastItems) {
    const prev = dishCounts.get(item.dishId);
    dishCounts.set(item.dishId, {
      dish_id: item.dishId,
      name: item.dishName,
      count: (prev?.count ?? 0) + item.quantity,
    });
  }

  return {
    order_count: pastOrders.length,
    favorite_restaurants: Array.from(restCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 3),
    favorite_dishes: Array.from(dishCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
  };
}
