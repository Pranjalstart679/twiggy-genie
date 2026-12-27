"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Loader2,
  MapPin,
  ShieldCheck,
  Sparkles,
  Utensils,
} from "lucide-react";
import { ALLERGENS, CITIES, DIETS } from "@twiggy/shared";
import { API_URL, apiFetch, type UserProfile } from "@/lib/api";

interface AuthScreenProps {
  onAuthenticated: (token: string, user: UserProfile) => void;
}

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
  const [serverStatus, setServerStatus] = useState<"checking" | "online" | "waking">("checking");

  // Pre-warm Render backend immediately on mount so login feels instant
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) setServerStatus((s) => (s === "checking" ? "waking" : s));
    }, 3000);

    fetch(`${API_URL}/api/health`)
      .then((res) => {
        if (active && res.ok) setServerStatus("online");
      })
      .catch(() => {
        if (active) setServerStatus("waking");
      })
      .finally(() => clearTimeout(timer));

    return () => {
      active = false;
      clearTimeout(timer);
    };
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
      setError(
        err instanceof Error
          ? err.message
          : "Could not reach Twiggy server. If hosted on Render free tier, wait 20 seconds for cold start and try again."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#faf9f7] flex items-center justify-center p-4 lg:p-8">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Hero Showcase */}
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-zinc-200 shadow-2xs text-xs font-medium">
            {serverStatus === "online" ? (
              <>
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span className="text-emerald-700">Live MCP Server Online</span>
              </>
            ) : (
              <>
                <Loader2 className="w-3.5 h-3.5 text-[#fc8019] animate-spin" />
                <span className="text-zinc-600">
                  {serverStatus === "waking"
                    ? "Waking up Render server (~30s cold start)..."
                    : "Connecting to Twiggy MCP server..."}
                </span>
              </>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#fc8019] text-white flex items-center justify-center shadow-md shadow-orange-500/20">
                <Utensils className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-zinc-900">
                  Twiggy Genie
                </h1>
                <p className="text-sm text-zinc-500 font-medium">
                  Safe AI Food Ordering via Remote MCP
                </p>
              </div>
            </div>

            <p className="text-base text-zinc-600 leading-relaxed max-w-xl pt-1">
              Order naturally in English, Hinglish, or by voice across 6 Indian cities. Every allergen check, diet rule, closed-restaurant gate, prompt-injection sanitizer, and ₹2,000+ confirmation is enforced deterministically in backend code.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 max-w-lg">
            <div className="bg-white border border-zinc-200 rounded-xl p-3.5 shadow-2xs">
              <div className="text-2xl font-extrabold text-zinc-900">120</div>
              <div className="text-xs text-zinc-500 mt-0.5">Restaurants across 6 cities</div>
            </div>
            <div className="bg-white border border-zinc-200 rounded-xl p-3.5 shadow-2xs">
              <div className="text-2xl font-extrabold text-zinc-900">3,000</div>
              <div className="text-xs text-zinc-500 mt-0.5">Dishes with live ETA</div>
            </div>
            <div className="bg-white border border-zinc-200 rounded-xl p-3.5 shadow-2xs">
              <div className="text-2xl font-extrabold text-emerald-600">0%</div>
              <div className="text-xs text-zinc-500 mt-0.5">Constraint violations</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-xl text-xs text-zinc-700">
            {[
              { icon: ShieldCheck, text: "Code-level Allergen & Diet Firewall" },
              { icon: CheckCircle2, text: "Single-use SHA-256 Confirmation IDs" },
              { icon: Cpu, text: "Remote Streamable HTTP /mcp Server" },
              { icon: MapPin, text: "Live Haversine ETA + SSE Order Tracking" },
            ].map(({ icon: Icon, text }) => (
              <div
                key={text}
                className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/80 border border-zinc-200/80"
              >
                <Icon className="w-4 h-4 text-[#fc8019] shrink-0" />
                <span className="font-medium">{text}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="lg:col-span-5 bg-white border border-zinc-200 rounded-2xl shadow-sm p-6 sm:p-7">
          <div className="grid grid-cols-3 gap-1 p-1 bg-zinc-100 rounded-lg mb-5 text-xs font-medium">
            {(["login", "signup", "eval"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setMode(tab);
                  setError(null);
                }}
                className={`py-2 rounded-md transition ${
                  mode === tab
                    ? "bg-white text-zinc-900 shadow-xs"
                    : "text-zinc-500 hover:text-zinc-800"
                }`}
              >
                {tab === "login" ? "Log In" : tab === "signup" ? "Sign Up" : "Quick Test"}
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
                      className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#fc8019]/30 focus:border-[#fc8019]"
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
                    className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#fc8019]/30 focus:border-[#fc8019]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 mb-1">Password</label>
                  <input
                    required
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-zinc-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#fc8019]/30 focus:border-[#fc8019]"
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
                  <label className="block text-xs font-medium text-zinc-700 mb-1.5">Allergens (Code-Blocked)</label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border transition ${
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
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {loading
                ? "Connecting to server..."
                : mode === "login"
                  ? "Sign In to Genie"
                  : mode === "signup"
                    ? "Create Account"
                    : "Create Instant Eval Session"}
            </button>
          </form>

          {mode === "login" && (
            <p className="mt-4 text-center text-xs text-zinc-500">
              Demo account pre-filled: <code className="bg-zinc-100 px-1.5 py-0.5 rounded">demo@twiggy.app</code> / <code className="bg-zinc-100 px-1.5 py-0.5 rounded">twiggy123</code>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
