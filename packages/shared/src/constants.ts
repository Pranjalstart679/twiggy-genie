export const CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

export type City = (typeof CITIES)[number];

export const CITY_COORDS: Record<City, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.96801, lng: 77.5871, defaultAddress: "12th Main, Indiranagar, Bengaluru" },
  Chennai: { lat: 13.06893, lng: 80.27467, defaultAddress: "Cathedral Road, Gopalapuram, Chennai" },
  Delhi: { lat: 28.62248, lng: 77.21457, defaultAddress: "Connaught Place, New Delhi" },
  Hyderabad: { lat: 17.38923, lng: 78.48036, defaultAddress: "Road No. 12, Banjara Hills, Hyderabad" },
  Mumbai: { lat: 19.05897, lng: 72.87822, defaultAddress: "Bandra Kurla Complex, Mumbai" },
  Pune: { lat: 18.51159, lng: 73.87447, defaultAddress: "Lane 7, Koregaon Park, Pune" },
};

export const CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
] as const;

export type Cuisine = (typeof CUISINES)[number];

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const ALLERGENS = [
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000; // 5 minutes

export const ORDER_LIFECYCLE_SECONDS = {
  ACCEPTED: 15,
  PREPARING: 45,
  OUT_FOR_DELIVERY: 90,
  DELIVERED: 150,
} as const;
