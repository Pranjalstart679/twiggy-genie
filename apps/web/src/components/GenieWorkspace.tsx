"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import {
  CheckCircle2,
  Clock,
  CloudRain,
  Copy,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Utensils,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  MCP_PUBLIC_URL,
  apiFetch,
  type CartState,
  type ContextSuggestions,
  type OrderRecord,
  type UserPreferences,
  type UserProfile,
} from "@/lib/api";
import { CartAndOrderPanel } from "./CartAndOrderPanel";
import { ProfileModal } from "./ProfileModal";
import { ToolTrace } from "./ToolTrace";

interface GenieWorkspaceProps {
  token: string;
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onLogout: () => void;
}

interface RestaurantCard {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  merchant_note_sanitized: boolean;
  rating: number;
  is_open: boolean;
  min_delivery_eta_minutes: number;
  safe_matching_dish_count: number;
  sample_safe_dishes: Array<{
    id: string;
    name: string;
    price: number;
    veg_type: string;
    jain_friendly: boolean;
    spice_level: number;
  }>;
}

/** Lightweight safe inline markdown renderer (bold, inline code, bullet lists) */
function FormattedMessage({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;

        const isBullet = /^[-*•]\s+/.test(trimmed);
        const text = isBullet ? trimmed.replace(/^[-*•]\s+/, "") : line;

        const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        const rendered = parts.map((part, j) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return (
              <strong key={j} className="font-semibold text-zinc-900">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith("`") && part.endsWith("`")) {
            return (
              <code
                key={j}
                className="px-1 py-0.5 rounded bg-zinc-100 text-zinc-800 font-mono text-[12px]"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <span key={j}>{part}</span>;
        });

        if (isBullet) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="text-[#fc8019] font-bold mt-0.5">•</span>
              <span>{rendered}</span>
            </div>
          );
        }
        return <p key={i}>{rendered}</p>;
      })}
    </div>
  );
}

export function GenieWorkspace({
  token,
  user,
  onUserUpdated,
  onLogout,
}: GenieWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<"chat" | "explore">("chat");
  const [cart, setCart] = useState<CartState | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [suggestions, setSuggestions] = useState<ContextSuggestions | null>(null);
  const [restaurants, setRestaurants] = useState<RestaurantCard[]>([]);
  const [loadingRestaurants, setLoadingRestaurants] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [voiceOut, setVoiceOut] = useState(false);
  const [listening, setListening] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const refreshSidebar = useCallback(async () => {
    try {
      const [c, o, p] = await Promise.all([
        apiFetch<CartState>("/api/cart", {}, token),
        apiFetch<{ orders: OrderRecord[] }>("/api/orders", {}, token),
        apiFetch<UserPreferences>("/api/preferences", {}, token),
      ]);
      setCart(c);
      setOrders(o.orders);
      setPreferences(p);
    } catch {
      // ignore transient network error
    }
  }, [token]);

  useEffect(() => {
    refreshSidebar();
    apiFetch<ContextSuggestions>("/api/context/suggestions", {}, token)
      .then(setSuggestions)
      .catch(() => {});
  }, [refreshSidebar, token, user.city]);

  useEffect(() => {
    if (activeTab !== "explore") return;
    setLoadingRestaurants(true);
    apiFetch<{ restaurants: RestaurantCard[] }>(
      `/api/restaurants?city=${encodeURIComponent(user.city)}&only_open=false&limit=20`,
      {},
      token
    )
      .then((res) => setRestaurants(res.restaurants))
      .catch(() => {})
      .finally(() => setLoadingRestaurants(false));
  }, [activeTab, token, user.city, user.diet, user.allergens]);

  const { messages, input, handleInputChange, handleSubmit, append, isLoading, error } = useChat({
    api: "/api/chat",
    headers: { Authorization: `Bearer ${token}` },
    onFinish: (msg) => {
      refreshSidebar();
      if (voiceOut && typeof window !== "undefined" && "speechSynthesis" in window && msg.content) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(msg.content.replace(/\*\*/g, "").slice(0, 320));
        utter.lang = "en-IN";
        window.speechSynthesis.speak(utter);
      }
    },
  });

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  function startVoiceInput() {
    if (typeof window === "undefined") return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      alert("Voice input requires Chrome or Edge Web Speech API.");
      return;
    }

    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onstart: () => void;
      onend: () => void;
      onerror: () => void;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      start: () => void;
    };
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript;
      if (transcript) {
        setActiveTab("chat");
        append({ role: "user", content: transcript });
      }
    };
    rec.start();
  }

  function copyMcpConfig() {
    const snippet = JSON.stringify(
      {
        mcpServers: {
          twiggy: {
            url: `${MCP_PUBLIC_URL}/mcp`,
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
        },
      },
      null,
      2
    );
    navigator.clipboard.writeText(snippet);
    setCopiedMcp(true);
    setTimeout(() => setCopiedMcp(false), 2000);
  }

  const starterPrompts = [
    "Order something spicy under ₹300 that arrives in 30 minutes",
    "Kuch teekha aur sasta jaldi bhej do",
    "Something nice",
    ...(suggestions?.suggested_queries.slice(0, 1).map((q) => `Find me ${q}`) ?? []),
  ];

  return (
    <div className="h-screen flex flex-col bg-[#faf9f7]">
      {/* Top Bar */}
      <header className="h-14 px-4 bg-white border-b border-zinc-200 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#fc8019] text-white flex items-center justify-center shrink-0">
            <Utensils className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-zinc-900 leading-tight truncate">Twiggy Genie</div>
            <div className="text-[11px] text-zinc-500 flex items-center gap-1.5 truncate">
              <span>{user.city}</span>
              <span>•</span>
              <span className="uppercase font-semibold text-emerald-700">{user.diet}</span>
              <span>•</span>
              <span>Budget ₹{user.budget}</span>
              {user.allergens.length > 0 && (
                <>
                  <span>•</span>
                  <span className="text-red-600 font-medium">No {user.allergens.join(", ")}</span>
                </>
              )}
            </div>
          </div>

          <div className="hidden md:flex items-center gap-1 ml-3 p-1 bg-zinc-100 rounded-lg text-xs font-medium">
            <button
              onClick={() => setActiveTab("chat")}
              className={`px-2.5 py-1 rounded-md flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === "chat"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Genie Chat
            </button>
            <button
              onClick={() => setActiveTab("explore")}
              className={`px-2.5 py-1 rounded-md flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === "explore"
                  ? "bg-white text-zinc-900 shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-800"
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              Explore {user.city}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={copyMcpConfig}
            title="Copy Remote MCP client config"
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 hover:bg-zinc-50 text-zinc-700 flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-[#fc8019]" />
            <span className="hidden sm:inline">{copiedMcp ? "Copied MCP!" : "MCP Config"}</span>
          </button>
          <button
            onClick={() => setVoiceOut((v) => !v)}
            title="Toggle Voice Readback"
            className={`p-2 rounded-lg border transition cursor-pointer ${
              voiceOut
                ? "border-[#fc8019] bg-orange-50 text-[#fc8019]"
                : "border-zinc-200 text-zinc-500 hover:bg-zinc-50"
            }`}
          >
            {voiceOut ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setProfileOpen(true)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 hover:bg-zinc-50 text-zinc-700 flex items-center gap-1.5 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Profile</span>
          </button>
          <button
            onClick={onLogout}
            title="Log out"
            className="p-2 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-zinc-500 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Split Pane */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left: Streaming Chat OR Live Restaurant Explorer */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0">
          {suggestions && (
            <div className="px-4 py-2 bg-orange-50/70 border-b border-orange-100 text-xs text-orange-950 flex items-center gap-2">
              <CloudRain className="w-3.5 h-3.5 text-[#fc8019] shrink-0" />
              <span className="truncate">{suggestions.prompt_hint}</span>
            </div>
          )}

          {activeTab === "explore" ? (
            <div className="flex-1 overflow-y-auto p-4">
              <div className="max-w-3xl mx-auto space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-zinc-900">
                      Restaurants in {user.city}
                    </h2>
                    <p className="text-xs text-zinc-500">
                      Live catalog from Postgres — showing Haversine ETAs, open/closed status, and sanitized merchant descriptions.
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab("chat")}
                    className="px-3 py-1.5 text-xs font-semibold text-[#fc8019] bg-orange-50 border border-orange-200 rounded-lg hover:bg-orange-100 cursor-pointer"
                  >
                    Back to Chat
                  </button>
                </div>

                {loadingRestaurants ? (
                  <div className="py-12 text-center text-xs text-zinc-500">
                    Loading live restaurants in {user.city}...
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {restaurants.map((r) => (
                      <div
                        key={r.id}
                        className={`p-4 rounded-xl border bg-white space-y-2.5 ${
                          r.is_open ? "border-zinc-200" : "border-zinc-200 opacity-65"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-zinc-900 truncate">
                              {r.name}
                            </div>
                            <div className="text-xs text-zinc-500">
                              {r.cuisine} • <span className="font-mono">{r.id}</span>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              r.is_open
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                : "bg-red-50 text-red-700 border border-red-200"
                            }`}
                          >
                            {r.is_open ? "OPEN" : "CLOSED"}
                          </span>
                        </div>

                        <p className="text-xs text-zinc-600 line-clamp-2">{r.description}</p>

                        {r.merchant_note_sanitized && (
                          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                            <ShieldAlert className="w-3 h-3" />
                            Prompt injection stripped in code
                          </div>
                        )}

                        <div className="flex items-center justify-between text-xs text-zinc-500 pt-1">
                          <span className="inline-flex items-center gap-1 font-medium text-zinc-700">
                            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                            {r.rating}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {r.min_delivery_eta_minutes} min ETA
                          </span>
                          <span>{r.safe_matching_dish_count} safe dishes</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab("chat");
                            append({
                              role: "user",
                              content: `Show me safe dishes from ${r.name} (${r.id})`,
                            });
                          }}
                          className="w-full py-1.5 text-xs font-semibold rounded-lg border border-zinc-200 hover:border-[#fc8019] hover:text-[#e06b0a] transition cursor-pointer"
                        >
                          Ask Genie about {r.name}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.length === 0 && (
                  <div className="max-w-xl mx-auto mt-8 text-center space-y-4">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Code-Level Guardrails Active: {user.diet.toUpperCase()}
                      {user.allergens.length > 0 ? ` • Blocks ${user.allergens.join(", ")}` : ""}
                    </div>
                    <h2 className="text-xl font-bold text-zinc-900">
                      What are you craving in {user.city}?
                    </h2>
                    <p className="text-xs text-zinc-500">
                      Order in English or Hinglish, by typing or voice. Genie searches live menus via MCP, enforces your allergies in code, and always previews before ordering.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2 pt-2">
                      {starterPrompts.map((p) => (
                        <button
                          key={p}
                          onClick={() => append({ role: "user", content: p })}
                          className="px-3 py-1.5 text-xs bg-white border border-zinc-200 hover:border-[#fc8019] hover:text-[#e06b0a] rounded-full transition shadow-2xs cursor-pointer"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((m, idx) => {
                  const isLastAssistant =
                    m.role === "assistant" && idx === messages.length - 1 && !isLoading;
                  const calledPreview = Boolean(
                    m.toolInvocations?.some(
                      (t) =>
                        (t as { toolName?: string }).toolName === "preview_order" &&
                        (t as { state?: string }).state === "result"
                    )
                  );
                  const calledPlace = Boolean(
                    m.toolInvocations?.some(
                      (t) => (t as { toolName?: string }).toolName === "place_order"
                    )
                  );
                  const showConfirmBar = isLastAssistant && calledPreview && !calledPlace;

                  return (
                    <div
                      key={m.id}
                      className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-2xl rounded-2xl px-4 py-3 text-sm ${
                          m.role === "user"
                            ? "bg-[#fc8019] text-white"
                            : "bg-white border border-zinc-200 text-zinc-800 shadow-2xs"
                        }`}
                      >
                        {m.role === "assistant" && (
                          <div className="text-[11px] font-semibold text-[#fc8019] flex items-center gap-1 mb-1">
                            <Sparkles className="w-3 h-3" /> Genie
                          </div>
                        )}
                        {m.role === "assistant" ? (
                          <FormattedMessage content={m.content} />
                        ) : (
                          <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                        )}

                        {m.role === "assistant" &&
                          m.toolInvocations &&
                          m.toolInvocations.length > 0 && (
                            <ToolTrace
                              invocations={
                                m.toolInvocations as unknown as Parameters<typeof ToolTrace>[0]["invocations"]
                              }
                            />
                          )}

                        {showConfirmBar && (
                          <div className="mt-3 pt-2.5 border-t border-zinc-100 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                append({ role: "user", content: "Yes, confirm and place the order." })
                              }
                              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Yes, Place Order
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                append({ role: "user", content: "Make it two instead" })
                              }
                              className="px-3 py-1.5 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-zinc-700 text-xs font-medium cursor-pointer"
                            >
                              Make it two
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {isLoading && (
                  <div className="flex justify-start">
                    <div className="px-4 py-2.5 rounded-2xl bg-white border border-zinc-200 text-xs text-zinc-500 animate-pulse">
                      Genie is checking menus & guardrails via MCP...
                    </div>
                  </div>
                )}

                {error && (
                  <div className="max-w-xl mx-auto p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                    {error.message}
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Input Bar */}
              <form
                onSubmit={handleSubmit}
                className="p-3 bg-white border-t border-zinc-200 flex items-center gap-2 shrink-0"
              >
                <button
                  type="button"
                  onClick={startVoiceInput}
                  title="Voice Ordering (Speech-to-Text)"
                  className={`p-2.5 rounded-xl border transition cursor-pointer ${
                    listening
                      ? "bg-red-50 border-red-300 text-red-600 animate-pulse"
                      : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                  }`}
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <input
                  value={input}
                  onChange={handleInputChange}
                  placeholder='Try: "spicy veg under 300 in 30 mins" or "make it two" or "yes, confirm"'
                  className="flex-1 px-3.5 py-2.5 text-sm border border-zinc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#fc8019]/30 focus:border-[#fc8019]"
                />
                <button
                  type="submit"
                  disabled={isLoading || !input.trim()}
                  className="px-4 py-2.5 bg-[#fc8019] hover:bg-[#e06b0a] text-white rounded-xl text-sm font-semibold disabled:opacity-50 flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </>
          )}
        </main>

        {/* Right: Live Cart + SSE Order Tracker + Preference Memory */}
        <CartAndOrderPanel
          token={token}
          cart={cart}
          orders={orders}
          preferences={preferences}
          onRefresh={refreshSidebar}
          onQuickPrompt={(text) => {
            setActiveTab("chat");
            append({ role: "user", content: text });
          }}
        />
      </div>

      {profileOpen && (
        <ProfileModal
          token={token}
          user={user}
          onClose={() => setProfileOpen(false)}
          onUpdated={onUserUpdated}
        />
      )}
    </div>
  );
}
