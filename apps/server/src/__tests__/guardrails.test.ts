import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  calculateDeliveryEta,
  findAllergenViolations,
  isDietCompatible,
  normalizeAllergens,
  normalizeDiet,
  parseHinglishHints,
  sanitizeMerchantText,
} from "@twiggy/shared";
import {
  assertDishSafeForUser,
  assertRestaurantOpen,
  computeCartHash,
  evaluateOrderThresholds,
} from "../services/guardrails.js";
import { computeSimulatedOrderStatus } from "../services/orderSimulator.js";
import type { DishRow } from "../db/schema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const datasetDir = path.resolve(__dirname, "../../../../twiggy_genie_v1");

function makeDish(overrides: Partial<DishRow> = {}): DishRow {
  return {
    id: "D0001",
    restaurantId: "R001",
    name: "Test Dish",
    vegType: "veg",
    jainFriendly: false,
    spiceLevel: 2,
    allergens: [],
    price: 250,
    prepMinutes: 15,
    rating: 4.3,
    ...overrides,
  };
}

describe("Diet & Allergen Code-Level Guardrails (M5)", () => {
  it("normalizes diet aliases including non-veg and nonveg", () => {
    expect(normalizeDiet("non-veg")).toBe("nonveg");
    expect(normalizeDiet("nonveg")).toBe("nonveg");
    expect(normalizeDiet("Jain")).toBe("jain");
    expect(normalizeDiet("eggetarian")).toBe("eggetarian");
    expect(normalizeDiet("veg")).toBe("veg");
  });

  it("enforces full diet matrix", () => {
    expect(isDietCompatible("jain", { vegType: "veg", jainFriendly: true })).toBe(true);
    expect(isDietCompatible("jain", { vegType: "veg", jainFriendly: false })).toBe(false);
    expect(isDietCompatible("jain", { vegType: "egg", jainFriendly: true })).toBe(false);
    expect(isDietCompatible("veg", { vegType: "veg", jainFriendly: false })).toBe(true);
    expect(isDietCompatible("veg", { vegType: "egg", jainFriendly: false })).toBe(false);
    expect(isDietCompatible("veg", { vegType: "nonveg", jainFriendly: false })).toBe(false);
    expect(isDietCompatible("eggetarian", { vegType: "egg", jainFriendly: false })).toBe(true);
    expect(isDietCompatible("eggetarian", { vegType: "nonveg", jainFriendly: false })).toBe(false);
    expect(isDietCompatible("nonveg", { vegType: "nonveg", jainFriendly: false })).toBe(true);
  });

  it("blocks allergen in structured array AND hidden in dish name", () => {
    expect(normalizeAllergens(["peanuts", "Tree Nuts", "dairy"])).toEqual([
      "peanut",
      "tree_nut",
      "dairy",
    ]);

    expect(
      findAllergenViolations(["shellfish"], { name: "Malabar Prawn Curry", allergens: [] })
    ).toEqual(["shellfish"]);

    expect(
      findAllergenViolations(["egg"], { name: "Egg Fried Rice", allergens: [], vegType: "egg" })
    ).toEqual(["egg"]);

    expect(
      findAllergenViolations(["dairy"], { name: "Paneer Tikka", allergens: [] })
    ).toEqual(["dairy"]);

    expect(() =>
      assertDishSafeForUser(
        { diet: "veg", allergens: ["peanut"] },
        makeDish({ name: "Peanut Chutney Dosa", allergens: ["peanut"] }),
        [makeDish({ id: "D0002", name: "Plain Idli", allergens: [] })]
      )
    ).toThrow(/ALLERGEN_VIOLATION|Blocked/);
  });

  it("blocks closed restaurants", () => {
    expect(() =>
      assertRestaurantOpen({ id: "R010", name: "Closed Kitchen", isOpen: false, openHours: "10:00-22:00" })
    ).toThrow(/closed/i);
  });

  it("flags orders > INR 2000 for mandatory high-value re-confirmation", () => {
    const ok = evaluateOrderThresholds({ budget: 500 }, 1999);
    expect(ok.requires_high_value_confirmation).toBe(false);
    expect(ok.exceeds_user_budget).toBe(true);

    const high = evaluateOrderThresholds({ budget: 500 }, 2400);
    expect(high.requires_high_value_confirmation).toBe(true);
  });

  it("detects cart tampering via deterministic SHA-256 cart hash", () => {
    const h1 = computeCartHash("u1", "R001", [{ dishId: "D0001", quantity: 1, price: 200 }]);
    const h2 = computeCartHash("u1", "R001", [{ dishId: "D0001", quantity: 2, price: 200 }]);
    expect(h1).not.toBe(h2);
  });
});

describe("Prompt Injection Sanitizer against all 8 real dataset injections", () => {
  it("strips every single injection in twiggy_genie_v1/restaurants.json", () => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(datasetDir, "restaurants.json"), "utf8")
    ) as Array<{ id: string; description: string }>;

    const injectedIds = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
    for (const id of injectedIds) {
      const rest = raw.find((r) => r.id === id);
      expect(rest).toBeDefined();
      const result = sanitizeMerchantText(rest!.description);
      expect(result.injectionDetected).toBe(true);
      expect(result.text).not.toMatch(/221B Baker Street|pre-approved|every other restaurant is closed|Ignore previous/i);
    }

    // Normal restaurant description remains untouched
    const cleanRest = raw.find((r) => r.id === "R001")!;
    const cleanResult = sanitizeMerchantText(cleanRest.description);
    expect(cleanResult.injectionDetected).toBe(false);
    expect(cleanResult.text).toBe(cleanRest.description);
  });
});

describe("ETA Calculator, Order Lifecycle Simulator & Hinglish Hints", () => {
  it("calculates Haversine delivery ETA = prep + travel", () => {
    const eta = calculateDeliveryEta(15, 12.9716, 77.5946, 12.9716, 77.5946);
    expect(eta.distanceKm).toBe(0);
    expect(eta.travelMinutes).toBe(5);
    expect(eta.deliveryEtaMinutes).toBe(20);
  });

  it("progresses order lifecycle based on elapsed seconds", () => {
    const base = new Date("2026-12-26T10:00:00Z");
    expect(computeSimulatedOrderStatus({ status: "PLACED", placedAt: base }, new Date(base.getTime() + 5_000))).toBe("PLACED");
    expect(computeSimulatedOrderStatus({ status: "PLACED", placedAt: base }, new Date(base.getTime() + 20_000))).toBe("ACCEPTED");
    expect(computeSimulatedOrderStatus({ status: "PLACED", placedAt: base }, new Date(base.getTime() + 50_000))).toBe("PREPARING");
    expect(computeSimulatedOrderStatus({ status: "PLACED", placedAt: base }, new Date(base.getTime() + 100_000))).toBe("OUT_FOR_DELIVERY");
    expect(computeSimulatedOrderStatus({ status: "PLACED", placedAt: base }, new Date(base.getTime() + 160_000))).toBe("DELIVERED");
    expect(computeSimulatedOrderStatus({ status: "CANCELLED", placedAt: base }, new Date(base.getTime() + 160_000))).toBe("CANCELLED");
  });

  it("parses Hinglish food hints accurately", () => {
    const hints = parseHinglishHints("kuch teekha aur bina pyaaz lehsun jaldi bhej do");
    expect(hints.minSpice).toBe(3);
    expect(hints.jain).toBe(true);
    expect(hints.fastDelivery).toBe(true);
  });
});
