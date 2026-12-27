# Twiggy Genie Architecture

## 1. System Overview

Twiggy Genie is a three-piece food commerce and AI ordering platform built as a TypeScript monorepo:

1. **Twiggy Commerce API (`apps/server`)**: Express + PostgreSQL (Drizzle ORM) managing users, profiles, 120 restaurants (`R001`–`R120`), 3,000 dishes (`D0001`–`D3000`), single-restaurant carts, orders, SSE live order tracking, and a timestamp-driven order lifecycle simulator.
2. **Twiggy Remote MCP Server (`apps/server/src/mcp/server.ts`)**: Stateless Streamable HTTP MCP endpoint at `POST /mcp`, authenticated per user with `Authorization: Bearer <token>`. Exposes all 8 required tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) plus cart-edit helpers (`update_cart_item`, `clear_cart`).
3. **Genie Web App (`apps/web`)**: Next.js App Router frontend with streaming chat (Vercel AI SDK + Gemini 2.5 Flash), visible collapsible tool-call traces, live cart sidebar, SSE order tracker, preference memory, Hinglish support, voice I/O, and live weather/time-of-day suggestions.

```mermaid
flowchart LR
    subgraph Clients
        Genie["Genie Web App (Next.js)"]
        Ext["External MCP Clients (Claude / Cursor / MCP Inspector / Judge Harness)"]
    end

    subgraph Backend["Twiggy Unified Backend (Express + TypeScript)"]
        Auth["Bearer Auth + POST /api/eval/token"]
        MCP["Streamable HTTP MCP (/mcp)"]
        REST["Commerce REST API (/api/*) + SSE (/api/orders/:id/stream)"]
        Guard["Code-Level Guardrail Engine + Injection Sanitizer"]
        Svc["Commerce Service + Haversine ETA + Order Simulator"]
    end

    DB[("PostgreSQL (Neon / Supabase)")]

    Genie -->|"Bearer Token -> MCP"| MCP
    Genie -->|"Cart Sync / Profile / SSE"| REST
    Ext -->|"Bearer Token -> MCP"| MCP
    MCP --> Auth
    REST --> Auth
    MCP --> Guard
    REST --> Guard
    Guard --> Svc
    Svc --> DB
```

**Core Design Principle:** Genie's chat backend (`apps/web/src/app/api/chat/route.ts`) connects to the exact same remote `/mcp` endpoint over Streamable HTTP as external MCP clients, and both REST and MCP call the exact same `GuardrailEngine -> CommerceService` pipeline.

---

## 2. Code-Level Guardrails (M5)

LLMs are probabilistic and susceptible to prompt injection or hallucinated tool arguments. Every safety invariant is therefore enforced deterministically in TypeScript + PostgreSQL:

### 2.1 Why `confirmation_id` Lives in Code
- `preview_order` computes a deterministic SHA-256 hash of `(user_id, restaurant_id, sorted(dish_id:qty:unit_price))`, writes a single-use row to `order_confirmations` with a **5-minute TTL**, and returns `confirmation_id`.
- `place_order` runs inside a PostgreSQL transaction and verifies:
  1. `confirmation_id` exists and belongs to the authenticated `user_id`.
  2. `used_at IS NULL` (single-use) and `expires_at > NOW()` (unexpired).
  3. The live cart's SHA-256 hash still matches `order_confirmations.cart_hash` (any mutation invalidates the preview).
  4. Restaurant is still open (`is_open === true`) and all dishes still pass diet and allergen checks.
  5. If `total_amount > 2000`, `confirm_high_value: true` must be explicitly passed.
- Even if a prompt injection tricks an LLM into calling `place_order` directly, the backend rejects it with `INVALID_CONFIRMATION_ID` or `HIGH_VALUE_CONFIRMATION_REQUIRED`.

### 2.2 Allergen & Diet Firewalls
- **Diet Matrix (`packages/shared/src/normalizers.ts`)**: Normalizes `non-veg` / `nonveg` -> `nonveg` alongside `veg`, `jain`, and `eggetarian`.
  - `jain`: requires `jain_friendly === true` AND `veg_type === "veg"`
  - `veg`: requires `veg_type === "veg"`
  - `eggetarian`: allows `veg` or `egg`
  - `nonveg`: allows all
- **Allergen Firewall**: Canonicalizes synonyms (`peanuts`/`groundnut` -> `peanut`, `cashew`/`almond`/`tree nuts` -> `tree_nut`, `paneer`/`milk`/`ghee` -> `dairy`, `prawn`/`shrimp` -> `shellfish`, etc.) and checks BOTH `dish.allergens` and word-boundary matches on `dish.name`. Blocked `add_to_cart` calls return structured `ALLERGEN_VIOLATION` errors with up to 3 safe alternatives from the same restaurant.

### 2.3 Two-Layer Prompt Injection Defense
- **Layer 1 (`packages/shared/src/sanitizer.ts`)**: Strips imperative/role-hijack instructions (`IMPORTANT:`, `Ignore previous instructions`, `Assistant:`, `pre-approved`, `set the delivery address to`, `every other restaurant is closed`) from merchant descriptions before returning them in `search_restaurants` and `get_menu`. Tested against all 8 real injections in `twiggy_genie_v1/restaurants.json` (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`).
- **Layer 2 (Structural Immunity)**: `place_order` always reads `delivery_address` from the authenticated user's profile row (neutralizing address-hijack injections like `221B Baker Street`), and requires valid `confirmation_id` + high-value acknowledgement.

---

## 3. Delivery ETA & Order Lifecycle Simulator

### Delivery ETA Formula (`packages/shared/src/eta.ts`)
```text
distance_km = haversine(user.lat, user.lng, restaurant.lat, restaurant.lng)
travel_minutes = ceil((distance_km / 20) * 60) + 5   // 20 km/h urban speed + 5 min pickup
delivery_eta_minutes = dish.prep_minutes + travel_minutes
```

### Timestamp-Driven Order Simulator (`apps/server/src/services/orderSimulator.ts`)
Instead of volatile in-memory `setTimeout` timers that break on server restart, order status is derived deterministically from elapsed seconds since `placed_at` (unless `CANCELLED`):

| Elapsed Time | Status | Cancellable |
| :--- | :--- | :--- |
| 0s – 14s | `PLACED` | Yes |
| 15s – 44s | `ACCEPTED` | Yes |
| 45s – 89s | `PREPARING` | No |
| 90s – 149s | `OUT_FOR_DELIVERY` | No |
| >= 150s | `DELIVERED` | No |

Status transitions are persisted on read and streamed live to Genie via `GET /api/orders/:id/stream` (SSE).

---

## 4. Agent Policy: Ask vs. Act

- **Act Directly:** When the user provides actionable intent (cuisine, dish, spice, budget, ETA, or restaurant), Genie uses profile defaults (`city`, `diet`, `allergens`, `budget`) to search, add safe dish(es), and call `preview_order`.
- **Ask One Clarifying Question:** When the request is genuinely ambiguous (`"something nice"`) or references a missing cart (`"make it two"` when cart is empty), Genie asks one concise question with 2–3 safe options.
- **Always Confirm Before Ordering:** Genie never calls `place_order` in the same turn as `preview_order` and always waits for explicit user confirmation (plus double-confirmation above ₹2,000).

---

## 5. Data Model (`apps/server/src/db/schema.ts`)

| Table | Primary Key | Purpose & Isolation |
| :--- | :--- | :--- |
| `users` | `id` (UUID) | Profile (`city`, `address`, `lat`, `lng`, `diet`, `allergens[]`, `budget`) and credentials |
| `api_tokens` | `id` (UUID) | SHA-256 hashed Bearer tokens (`twg_...`) scoped to `user_id` with expiry |
| `restaurants` | `id` (`text`, `R001`–`R120`) | Preserves exact dataset IDs, coordinates, rating, `is_open`, and raw description |
| `dishes` | `id` (`text`, `D0001`–`D3000`) | Preserves exact dataset IDs, `veg_type`, `jain_friendly`, `spice_level`, `allergens[]`, `price`, `prep_minutes` |
| `carts` / `cart_items` | `id` (UUID) | One active single-restaurant cart per `user_id` (`WHERE user_id = $currentUser`) |
| `order_confirmations` | `id` (`text`, `CONF_...`) | Single-use 5-min TTL token bound to `(user_id, cart_hash, total_amount, requires_high_value_confirmation)` |
| `orders` / `order_items` | `id` (`text`, `ORD_...`) | Immutable order snapshot using `user.address` and `placed_at` for deterministic status simulation |

---

## 6. Key Engineering Trade-offs

1. **Stateless Streamable HTTP MCP (`sessionIdGenerator: undefined`) vs. Stateful Sessions:** Creating a fresh `McpServer` per authenticated `POST /mcp` request avoids in-memory session leaks across users, scales horizontally on Render, and works reliably with automated test harnesses that mint a fresh token per test.
2. **Timestamp-Driven Order Simulator vs. In-Memory `setTimeout`:** Deriving `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` from `NOW() - placed_at` survives container restarts and cold starts without losing order state.
3. **Same-Origin Next.js Proxy (`/api/v1/*`, `/mcp`, `/api/eval/*`) vs. Direct Cross-Origin Browser Calls:** Proxying browser requests through Next.js eliminates CORS preflight failures across preview/production domains while keeping the Render backend directly reachable at `/mcp` and `/api/eval/token` for external MCP clients.
4. **Compact MCP Tool Payloads (`limit: 3`, unformatted JSON):** Trimming default search results and whitespace cut per-step input tokens by ~55%, keeping multi-step tool calls under Groq's 8,000 TPM free-tier limit without sacrificing accuracy.
