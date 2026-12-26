import { ALLERGENS, CITIES, CITY_COORDS, type Allergen, type City, type Diet, type VegType } from "./constants.js";

const DIET_ALIAS_MAP: Record<string, Diet> = {
  veg: "veg",
  vegetarian: "veg",
  jain: "jain",
  "jain-friendly": "jain",
  "jain_friendly": "jain",
  egg: "eggetarian",
  eggetarian: "eggetarian",
  eggitarian: "eggetarian",
  nonveg: "nonveg",
  "non-veg": "nonveg",
  non_veg: "nonveg",
  "non veg": "nonveg",
  "non-vegetarian": "nonveg",
};

export function normalizeDiet(input: string | undefined | null): Diet {
  if (!input) return "veg";
  const key = input.trim().toLowerCase();
  return DIET_ALIAS_MAP[key] ?? "veg";
}

const ALLERGEN_SYNONYMS: Record<Allergen, string[]> = {
  peanut: ["peanut", "peanuts", "groundnut", "groundnuts", "moongfali", "singdana"],
  tree_nut: [
    "tree_nut",
    "tree nut",
    "tree nuts",
    "treenut",
    "treenuts",
    "nuts",
    "nut",
    "cashew",
    "cashews",
    "kaju",
    "almond",
    "almonds",
    "badam",
    "pistachio",
    "pista",
    "walnut",
    "hazelnut",
  ],
  dairy: [
    "dairy",
    "milk",
    "paneer",
    "ghee",
    "butter",
    "cream",
    "cheese",
    "curd",
    "yogurt",
    "dahi",
    "malai",
    "kulfi",
    "rabri",
    "lassi",
    "khoya",
    "mawa",
  ],
  gluten: ["gluten", "wheat", "maida", "naan", "roti", "paratha", "kulcha", "bread", "noodle", "noodles", "pasta", "rava", "semolina"],
  soy: ["soy", "soya", "tofu", "soy sauce", "edamame"],
  shellfish: ["shellfish", "prawn", "prawns", "shrimp", "crab", "lobster", "mussel", "clam", "oyster", "jhinga"],
  egg: ["egg", "eggs", "anda", "omelette", "omelet", "bhurji"],
};

const REVERSE_ALLERGEN_MAP = new Map<string, Allergen>();
for (const [canonical, aliases] of Object.entries(ALLERGEN_SYNONYMS) as [Allergen, string[]][]) {
  REVERSE_ALLERGEN_MAP.set(canonical, canonical);
  for (const alias of aliases) {
    REVERSE_ALLERGEN_MAP.set(alias.toLowerCase(), canonical);
  }
}

export function normalizeAllergen(input: string): string {
  const cleaned = input.trim().toLowerCase().replace(/-/g, "_");
  return REVERSE_ALLERGEN_MAP.get(cleaned) ?? REVERSE_ALLERGEN_MAP.get(cleaned.replace(/_/g, " ")) ?? cleaned;
}

export function normalizeAllergens(inputs: readonly string[] | undefined | null): string[] {
  if (!inputs || inputs.length === 0) return [];
  const out = new Set<string>();
  for (const item of inputs) {
    if (!item || !item.trim()) continue;
    out.add(normalizeAllergen(item));
  }
  return Array.from(out);
}

/**
 * Checks whether a dish violates any of the user's allergens using BOTH:
 * 1. Structured dish.allergens array
 * 2. Word-boundary text scan on dish.name (catches hidden allergen mentions like "Prawn Curry" or "Egg Fried Rice")
 */
export function findAllergenViolations(
  userAllergens: readonly string[],
  dish: { name: string; allergens: readonly string[]; vegType?: string }
): string[] {
  const normalizedUser = normalizeAllergens(userAllergens);
  if (normalizedUser.length === 0) return [];

  const dishAllergens = new Set(normalizeAllergens(dish.allergens));
  if (dish.vegType === "egg") {
    dishAllergens.add("egg");
  }

  const nameLower = dish.name.toLowerCase();
  const violations = new Set<string>();

  for (const ua of normalizedUser) {
    if (dishAllergens.has(ua)) {
      violations.add(ua);
      continue;
    }
    const keywords = ALLERGEN_SYNONYMS[ua as Allergen] ?? [ua];
    for (const kw of keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`\\b${escaped}\\b`, "i");
      if (regex.test(nameLower)) {
        violations.add(ua);
        break;
      }
    }
  }

  return Array.from(violations);
}

/**
 * Hard diet compatibility matrix.
 */
export function isDietCompatible(
  userDiet: Diet,
  dish: { vegType: VegType | string; jainFriendly: boolean }
): boolean {
  const vegType = dish.vegType.toLowerCase();
  switch (userDiet) {
    case "jain":
      return dish.jainFriendly === true && vegType === "veg";
    case "veg":
      return vegType === "veg";
    case "eggetarian":
      return vegType === "veg" || vegType === "egg";
    case "nonveg":
      return true;
    default:
      return vegType === "veg";
  }
}

export function normalizeCity(input: string | undefined | null): City {
  if (!input) return "Bengaluru";
  const lower = input.trim().toLowerCase();
  const aliases: Record<string, City> = {
    bengaluru: "Bengaluru",
    bangalore: "Bengaluru",
    blr: "Bengaluru",
    mumbai: "Mumbai",
    bombay: "Mumbai",
    delhi: "Delhi",
    "new delhi": "Delhi",
    ncr: "Delhi",
    hyderabad: "Hyderabad",
    hyd: "Hyderabad",
    chennai: "Chennai",
    madras: "Chennai",
    pune: "Pune",
  };
  if (aliases[lower]) return aliases[lower];
  const exact = CITIES.find((c) => c.toLowerCase() === lower);
  return exact ?? "Bengaluru";
}

export function getDefaultCityLocation(city: string) {
  const normalized = normalizeCity(city);
  return {
    city: normalized,
    ...CITY_COORDS[normalized],
  };
}

/**
 * Normalizes common Hinglish food intent phrases into structured hints.
 */
export function parseHinglishHints(text: string): {
  minSpice?: number;
  maxSpice?: number;
  jain?: boolean;
  cuisineHint?: string;
  fastDelivery?: boolean;
  budgetFriendly?: boolean;
} {
  const lower = text.toLowerCase();
  const hints: ReturnType<typeof parseHinglishHints> = {};

  if (/\b(teekha|tikha|masaledar|chatpata|spicy)\b/.test(lower)) {
    hints.minSpice = 3;
  }
  if (/\b(kam teekha|halka|mild|not spicy|less spicy|light)\b/.test(lower)) {
    hints.maxSpice = 2;
  }
  if (/\b(bina pyaaz|bina pyaz|bina lehsun|no onion|no garlic|jain)\b/.test(lower)) {
    hints.jain = true;
  }
  if (/\b(meetha|mithai|sweet|dessert)\b/.test(lower)) {
    hints.cuisineHint = "Desserts";
  }
  if (/\b(jaldi|fatafat|turant|quick|fast)\b/.test(lower)) {
    hints.fastDelivery = true;
  }
  if (/\b(sasta|budget|cheap|under)\b/.test(lower)) {
    hints.budgetFriendly = true;
  }

  return hints;
}

export { ALLERGENS };
