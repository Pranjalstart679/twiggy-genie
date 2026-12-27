// Same-origin Next.js rewrite (/api/v1/* -> BACKEND_URL/api/*) eliminates browser CORS issues completely
export const API_URL = "/api/v1";
export const MCP_PUBLIC_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: string;
  allergens: string[];
  budget: number;
}

export interface CartItem {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartState {
  empty: boolean;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
  } | null;
  items: CartItem[];
  item_count: number;
  total_amount: number;
  eta_minutes: number;
  delivery_address?: string;
  exceeds_user_budget: boolean;
  requires_high_value_confirmation: boolean;
  warnings: string[];
}

export interface OrderRecord {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  can_cancel: boolean;
  total_amount: number;
  eta_minutes: number;
  delivery_address: string;
  placed_at: string;
  progress_step: number;
  total_steps: number;
  items: Array<{
    dish_id: string;
    name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
}

export interface ContextSuggestions {
  city: string;
  meal_period: string;
  weather: { temp_c: number; condition: string; is_rainy: boolean } | null;
  prompt_hint: string;
  suggested_queries: string[];
}

export interface UserPreferences {
  order_count: number;
  favorite_restaurants: Array<{ restaurant_id: string; name: string; count: number }>;
  favorite_dishes: Array<{ dish_id: string; name: string; count: number }>;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const normalizedPath = path.startsWith("/api/") ? path.slice(4) : path;
  const res = await fetch(`${API_URL}${normalizedPath}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || `Request failed (${res.status})`);
  }
  return data as T;
}
