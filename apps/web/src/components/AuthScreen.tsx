"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Loader2, Utensils } from "lucide-react";
import { ALLERGENS, CITIES, DIETS } from "@twiggy/shared";
import { API_URL, apiFetch, type UserProfile } from "@/lib/api";

interface AuthScreenProps {
  onAuthenticated: (token: string, user: UserProfile) => void;
}

const EXAMPLE_ORDERS = [
  "Spicy veg under ₹300 that arrives in 30 mins, no peanuts",
  "Light Jain lunch in Mumbai",
  "Kuch teekha aur sasta jaldi bhej do",
];

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "signup" | "eval">("login");
  const [email, setEmail] = useState("demo@twiggy.app");
  const [password, setPassword] = useState("twiggy123");
  const [name, setName] = useState("");
  const [city, setCity] = useState<string>("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<string>("veg");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budget, setBudget] = useState<number>(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quietly warm up the backend in the background
  useEffect(() => {
    fetch(`${API_URL}/health`).catch(() => {});
  }, []);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === "login") {
        const res = await apiFetch<{ token: string; user: UserProfile }>("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        onAuthenticated(res.token, res.user);
      } else if (mode === "signup") {
        const res = await apiFetch<{ token: string; user: UserProfile }>("/api/auth/signup", {
          method: "POST",
          body: JSON.stringify({
            email,
            password,
            name,
            city,
            address: address || undefined,
            diet,
            allergens,
            budget,
          }),
        });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await apiFetch<{ token: string; user: UserProfile }>("/api/eval/token", {
          method: "POST",
          body: JSON.stringify({ diet, allergens, city, budget }),
        });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#faf9f7] flex flex-col">
      <header className="w-full max-w-5xl mx-auto px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#fc8019] text-white flex items-center justify-center">
            <Utensils className="w-5 h-5" />
          </div>
          <span className="text-lg font-bold tracking-tight text-zinc-900">Twiggy</span>
          <span className="text-xs font-medium text-zinc-400 border-l border-zinc-200 pl-2.5">
            Genie
          </span>
        </div>
        <div className="hidden sm:flex items-center gap-3 text-xs text-zinc-500">
          <span>6 Cities</span>
          <span>•</span>
          <span>120 Restaurants</span>
          <span>•</span>
          <span>3,000 Dishes</span>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-6 pb-12 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left Editorial Column */}
          <div className="lg:col-span-7 space-y-6">
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-zinc-900 leading-[1.1]">
              Good food, ordered the way you talk.
            </h1>

            <p className="text-base text-zinc-600 leading-relaxed max-w-lg">
              Tell Genie what you feel like eating — in English, Hinglish, or by voice. Your diet, allergies, budget, and delivery time are always respected before anything hits your cart.
            </p>

            <div className="space-y-2 pt-1 max-w-md">
              <div className="text-xs font-medium text-zinc-400">Try asking Genie</div>
              <div className="space-y-2">
                {EXAMPLE_ORDERS.map((example) => (
                  <div
                    key={example}
                    className="px-3.5 py-2.5 rounded-xl bg-white border border-zinc-200/90 text-sm text-zinc-700"
                  >
                    &ldquo;{example}&rdquo;
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-2">
              {CITIES.map((c) => (
                <span
                  key={c}
                  className="px-2.5 py-1 rounded-full text-xs text-zinc-500 bg-zinc-100/80"
                >
                  {c}
                </span>
              ))}
            </div>
          </div>

          {/* Right Auth Card */}
          <div className="lg:col-span-5 bg-white border border-zinc-200 rounded-2xl p-6 sm:p-7">
            <div className="grid grid-cols-3 gap-1 p-1 bg-zinc-100 rounded-lg mb-5 text-xs font-medium">
              {(["login", "signup", "eval"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setMode(tab);
                    setError(null);
                  }}
                  className={`py-2 rounded-md transition cursor-pointer ${
                    mode === tab
                      ? "bg-white text-zinc-900 shadow-2xs"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  {tab === "login" ? "Log In" : tab === "signup" ? "Sign Up" : "Quick Profile"}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode !== "eval" && (
                <>
                  {mode === "signup" && (
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">Full Name</label>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Priya Sharma"
                        className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#fc8019]/25 focus:border-[#fc8019]"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Email</label>
                    <input
                      required
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#fc8019]/25 focus:border-[#fc8019]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Password</label>
                    <input
                      required
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#fc8019]/25 focus:border-[#fc8019]"
                    />
                  </div>
                </>
              )}

              {mode !== "login" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">City</label>
                      <select
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-lg bg-white"
                      >
                        {CITIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">Diet</label>
                      <select
                        value={diet}
                        onChange={(e) => setDiet(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-lg bg-white"
                      >
                        {DIETS.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">Default Budget (₹)</label>
                    <input
                      type="number"
                      min={100}
                      max={10000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-lg"
                    />
                  </div>

                  {mode === "signup" && (
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">Delivery Address (optional)</label>
                      <input
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Auto-filled from city if blank"
                        className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-lg"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1.5">Allergies to avoid</label>
                    <div className="flex flex-wrap gap-1.5">
                      {ALLERGENS.map((a) => {
                        const active = allergens.includes(a);
                        return (
                          <button
                            key={a}
                            type="button"
                            onClick={() => toggleAllergen(a)}
                            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition cursor-pointer ${
                              active
                                ? "bg-red-50 border-red-300 text-red-700"
                                : "bg-zinc-50 border-zinc-200 text-zinc-600 hover:bg-zinc-100"
                            }`}
                          >
                            {active ? `No ${a}` : a}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {error && (
                <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-[#fc8019] hover:bg-[#e06b0a] text-white text-sm font-semibold rounded-lg transition disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>
                      {mode === "login"
                        ? "Continue"
                        : mode === "signup"
                          ? "Create Account"
                          : "Start Ordering"}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {mode === "login" && (
              <p className="mt-4 text-center text-xs text-zinc-400">
                Demo account: <span className="text-zinc-600">demo@twiggy.app</span> / <span className="text-zinc-600">twiggy123</span>
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
