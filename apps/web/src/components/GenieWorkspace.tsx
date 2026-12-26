"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import {
  CloudRain,
  Copy,
  LogOut,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Utensils,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  API_URL,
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

export function GenieWorkspace({
  token,
  user,
  onUserUpdated,
  onLogout,
}: GenieWorkspaceProps) {
  const [cart, setCart] = useState<CartState | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [suggestions, setSuggestions] = useState<ContextSuggestions | null>(null);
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

  const { messages, input, handleInputChange, handleSubmit, append, isLoading, error } = useChat({
    api: "/api/chat",
    headers: { Authorization: `Bearer ${token}` },
    onFinish: (msg) => {
      refreshSidebar();
      if (voiceOut && typeof window !== "undefined" && "speechSynthesis" in window && msg.content) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(msg.content.slice(0, 320));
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
            url: `${API_URL}/mcp`,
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
        <div className="flex items-center gap-2.5 min-w-0">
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
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={copyMcpConfig}
            title="Copy Remote MCP client config"
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 hover:bg-zinc-50 text-zinc-700 flex items-center gap-1.5"
          >
            <Copy className="w-3.5 h-3.5 text-[#fc8019]" />
            <span className="hidden sm:inline">{copiedMcp ? "Copied MCP!" : "MCP Config"}</span>
          </button>
          <button
            onClick={() => setVoiceOut((v) => !v)}
            title="Toggle Voice Readback"
            className={`p-2 rounded-lg border transition ${
              voiceOut
                ? "border-[#fc8019] bg-orange-50 text-[#fc8019]"
                : "border-zinc-200 text-zinc-500 hover:bg-zinc-50"
            }`}
          >
            {voiceOut ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            onClick={() => setProfileOpen(true)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 hover:bg-zinc-50 text-zinc-700 flex items-center gap-1.5"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Profile</span>
          </button>
          <button
            onClick={onLogout}
            title="Log out"
            className="p-2 rounded-lg border border-zinc-200 hover:bg-zinc-50 text-zinc-500"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Split Pane */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        {/* Left: Streaming Chat + Visible Tool Trace */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0">
          {suggestions && (
            <div className="px-4 py-2 bg-orange-50/70 border-b border-orange-100 text-xs text-orange-950 flex items-center gap-2">
              <CloudRain className="w-3.5 h-3.5 text-[#fc8019] shrink-0" />
              <span className="truncate">{suggestions.prompt_hint}</span>
            </div>
          )}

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
                      className="px-3 py-1.5 text-xs bg-white border border-zinc-200 hover:border-[#fc8019] hover:text-[#e06b0a] rounded-full transition shadow-2xs"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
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
                  <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                  {m.role === "assistant" && m.toolInvocations && m.toolInvocations.length > 0 && (
                    <ToolTrace
                      invocations={m.toolInvocations as unknown as Parameters<typeof ToolTrace>[0]["invocations"]}
                    />
                  )}
                </div>
              </div>
            ))}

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
              className={`p-2.5 rounded-xl border transition ${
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
              className="px-4 py-2.5 bg-[#fc8019] hover:bg-[#e06b0a] text-white rounded-xl text-sm font-semibold disabled:opacity-50 flex items-center gap-1.5 transition"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </main>

        {/* Right: Live Cart + SSE Order Tracker + Preference Memory */}
        <CartAndOrderPanel
          token={token}
          cart={cart}
          orders={orders}
          preferences={preferences}
          onRefresh={refreshSidebar}
          onQuickPrompt={(text) => append({ role: "user", content: text })}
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
