"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Clock,
  MapPin,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Trash2,
  XCircle,
} from "lucide-react";
import { API_URL, apiFetch, type CartState, type OrderRecord, type UserPreferences } from "@/lib/api";

interface CartAndOrderPanelProps {
  token: string;
  cart: CartState | null;
  orders: OrderRecord[];
  preferences: UserPreferences | null;
  onRefresh: () => void;
  onQuickPrompt: (text: string) => void;
}

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

export function CartAndOrderPanel({
  token,
  cart,
  orders,
  preferences,
  onRefresh,
  onQuickPrompt,
}: CartAndOrderPanelProps) {
  const [liveOrder, setLiveOrder] = useState<OrderRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const activeOrder =
    liveOrder ??
    orders.find((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED") ??
    orders[0] ??
    null;

  // G3: Subscribe to SSE live order tracking for the latest non-terminal order
  const activeOrderId = orders[0]?.order_id;
  const activeOrderStatus = orders[0]?.status;

  useEffect(() => {
    if (!activeOrderId || !token) return;
    if (activeOrderStatus === "DELIVERED" || activeOrderStatus === "CANCELLED") {
      setLiveOrder(orders[0]);
      return;
    }

    const es = new EventSource(
      `${API_URL}/api/orders/${encodeURIComponent(activeOrderId)}/stream?token=${encodeURIComponent(token)}`
    );
    es.addEventListener("order_update", (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as OrderRecord;
        setLiveOrder(parsed);
      } catch {
        // ignore malformed chunk
      }
    });
    es.onerror = () => {
      es.close();
    };
    return () => es.close();
  }, [activeOrderId, activeOrderStatus, token]);

  async function updateQty(dishId: string, qty: number) {
    setBusy(true);
    try {
      await apiFetch(`/api/cart/items/${dishId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity: qty }),
      }, token);
      onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function clearCart() {
    setBusy(true);
    try {
      await apiFetch("/api/cart", { method: "DELETE" }, token);
      onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function cancelActiveOrder(orderId: string) {
    setBusy(true);
    try {
      const updated = await apiFetch<OrderRecord>(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "Cancelled from Genie live tracker" }),
      }, token);
      setLiveOrder(updated);
      onRefresh();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not cancel order");
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside className="w-full lg:w-96 border-t lg:border-t-0 lg:border-l border-zinc-200 bg-white flex flex-col overflow-y-auto">
      {/* Live Cart Section */}
      <div className="p-4 border-b border-zinc-200">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-zinc-900 flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#fc8019]" />
            Live Cart
            {cart && !cart.empty && (
              <span className="px-1.5 py-0.5 text-[11px] rounded-full bg-orange-100 text-[#fc8019] font-semibold">
                {cart.item_count}
              </span>
            )}
          </h2>
          {cart && !cart.empty && (
            <button
              onClick={clearCart}
              disabled={busy}
              className="text-xs text-zinc-400 hover:text-red-600 flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>

        {!cart || cart.empty ? (
          <div className="py-8 text-center text-xs text-zinc-400 border border-dashed border-zinc-200 rounded-xl">
            Your cart is empty. Ask Genie to find something tasty!
          </div>
        ) : (
          <div className="space-y-3">
            {cart.restaurant && (
              <div className="p-2.5 rounded-lg bg-zinc-50 border border-zinc-200/80">
                <div className="text-xs font-semibold text-zinc-900">{cart.restaurant.name}</div>
                <div className="text-[11px] text-zinc-500 flex items-center gap-2 mt-0.5">
                  <span>{cart.restaurant.cuisine}</span>
                  <span>•</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" /> {cart.eta_minutes} min ETA
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {cart.items.map((item) => (
                <div
                  key={item.dish_id}
                  className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-zinc-100 last:border-0"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-800 truncate">{item.name}</div>
                    <div className="text-[11px] text-zinc-400">
                      ₹{item.unit_price} × {item.quantity}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      disabled={busy}
                      onClick={() => updateQty(item.dish_id, item.quantity - 1)}
                      className="w-6 h-6 rounded border border-zinc-200 flex items-center justify-center hover:bg-zinc-50"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-5 text-center font-semibold">{item.quantity}</span>
                    <button
                      disabled={busy}
                      onClick={() => updateQty(item.dish_id, item.quantity + 1)}
                      className="w-6 h-6 rounded border border-zinc-200 flex items-center justify-center hover:bg-zinc-50"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <span className="w-12 text-right font-semibold text-zinc-800">
                      ₹{item.line_total}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {cart.warnings.length > 0 && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                <div className="space-y-1">
                  {cart.warnings.map((w, idx) => (
                    <div key={idx}>{w}</div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-zinc-200 flex items-center justify-between text-sm font-bold text-zinc-900">
              <span>Total</span>
              <span>₹{cart.total_amount}</span>
            </div>

            <button
              type="button"
              onClick={() => onQuickPrompt("Preview my order so I can confirm")}
              className="w-full py-2 text-xs font-semibold text-white bg-[#fc8019] hover:bg-[#e06b0a] rounded-lg transition"
            >
              Preview & Confirm in Chat
            </button>
          </div>
        )}
      </div>

      {/* G3: Live Order Tracker (SSE) */}
      <div className="p-4 border-b border-zinc-200">
        <h2 className="text-sm font-bold text-zinc-900 flex items-center gap-2 mb-3">
          <Package className="w-4 h-4 text-[#fc8019]" />
          Live Order Tracker (SSE)
        </h2>

        {!activeOrder ? (
          <div className="text-xs text-zinc-400">No orders placed yet.</div>
        ) : (
          <div className="p-3 rounded-xl border border-zinc-200 bg-zinc-50/70 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-zinc-900">{activeOrder.restaurant_name}</div>
                <div className="text-[11px] font-mono text-zinc-500">{activeOrder.order_id}</div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  activeOrder.status === "CANCELLED"
                    ? "bg-red-100 text-red-700"
                    : activeOrder.status === "DELIVERED"
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-orange-100 text-[#fc8019]"
                }`}
              >
                {activeOrder.status.replace(/_/g, " ")}
              </span>
            </div>

            {activeOrder.status !== "CANCELLED" && (
              <div className="grid grid-cols-5 gap-1">
                {STEPS.map((step, i) => {
                  const active = i + 1 <= activeOrder.progress_step;
                  return (
                    <div key={step} className="space-y-1">
                      <div
                        className={`h-1.5 rounded-full transition-all ${
                          active ? "bg-[#fc8019]" : "bg-zinc-200"
                        }`}
                      />
                      <div className="text-[9px] text-zinc-500 truncate">{step.split("_")[0]}</div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="text-[11px] text-zinc-600 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="truncate">{activeOrder.delivery_address}</span>
            </div>

            <div className="flex items-center justify-between text-xs pt-1 border-t border-zinc-200">
              <span className="font-semibold text-zinc-900">₹{activeOrder.total_amount}</span>
              {activeOrder.can_cancel && (
                <button
                  disabled={busy}
                  onClick={() => cancelActiveOrder(activeOrder.order_id)}
                  className="text-xs text-red-600 hover:underline flex items-center gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Cancel Order
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* G2: Preference Memory ("Your Usual") */}
      {preferences && preferences.order_count > 0 && (
        <div className="p-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 mb-2">
            Your Usual ({preferences.order_count} past orders)
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {preferences.favorite_restaurants.slice(0, 2).map((r) => (
              <button
                key={r.restaurant_id}
                onClick={() => onQuickPrompt(`Order my usual from ${r.name}`)}
                className="px-2.5 py-1 text-xs rounded-full bg-orange-50 text-[#e06b0a] border border-orange-200 hover:bg-orange-100 transition"
              >
                Usual from {r.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
