# Twiggy Genie

AI-powered food ordering platform for Twiggy across 6 Indian cities (Bengaluru, Chennai, Delhi, Hyderabad, Mumbai, Pune), consisting of:
1. **Twiggy Commerce API** (Express + TypeScript + PostgreSQL / Drizzle ORM)
2. **Twiggy Remote MCP Server** (`POST /mcp`, Streamable HTTP, per-user Bearer auth)
3. **Genie Web App** (Next.js App Router + Vercel AI SDK + Gemini 2.5 Flash)

See [ARCHITECTURE.md](./ARCHITECTURE.md) for system diagrams, guardrail design, ETA math, and walkthrough notes.

---

## Quick Start

### 1. Configure Environment
Copy `.env.example` to `.env` in the repository root and fill in:
- `DATABASE_URL` (PostgreSQL connection string — Neon or Supabase)
- `GOOGLE_GENERATIVE_AI_API_KEY` (Google AI Studio key for Gemini 2.5 Flash)

### 2. Install, Push Schema & Seed Dataset
```bash
npm install
npm run db:push
npm run db:seed
```
This seeds all **120 restaurants** (`R001`–`R120`), **3,000 dishes** (`D0001`–`D3000`) with original IDs preserved, and a demo user (`demo@twiggy.app` / `twiggy123`).

### 3. Run Locally
```bash
# Terminal 1: Commerce API + Remote MCP Server (http://localhost:4000)
npm run dev:server

# Terminal 2: Genie Web App (http://localhost:3000)
npm run dev:web
```

---

## Getting a Test Token & Connecting an MCP Client

### 1. Mint a Fresh Per-User Test Token
```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```
Response:
```json
{
  "token": "twg_...",
  "user": { "city": "Bengaluru", "diet": "veg", "allergens": ["peanut"], "budget": 500 }
}
```

### 2. Connect via MCP Inspector / Cursor / Claude Desktop
Use Streamable HTTP at `<SERVER_URL>/mcp` with `Authorization: Bearer <token>`:
```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://localhost:4000/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_TOKEN_FROM_EVAL_ENDPOINT>"
      }
    }
  }
}
```

### Exposed MCP Tools
- `search_restaurants` — Filter by city, cuisine, query, veg/jain, price, rating, spice level, and delivery ETA.
- `get_menu` — Fetch restaurant menu with per-dish ETA and `safe_for_user` / `allergen_violations` flags.
- `add_to_cart` — Enforces closed-restaurant, allergen, and diet firewalls in code; returns safe alternatives on block.
- `update_cart_item` & `clear_cart` — Multi-turn cart editing helpers.
- `view_cart` — Itemized cart, ETA, and budget / high-value (> ₹2,000) warnings.
- `preview_order` — Returns a single-use, 5-minute `confirmation_id` bound to the SHA-256 hash of the cart.
- `place_order` — Requires valid `confirmation_id` (and `confirm_high_value: true` above ₹2,000).
- `track_order` — Live status from the timestamp-driven order simulator (`PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED`).
- `cancel_order` — Cancels orders in `PLACED` or `ACCEPTED` states; rejects once `PREPARING`.

---

## Tests & Evals

### Unit & Guardrail Tests
```bash
npm test
```
Verifies the diet matrix, allergen firewall (structured + dish-name scan), closed-restaurant blocking, cart-hash tampering, high-value (> ₹2,000) gating, Haversine ETA math, order lifecycle transitions, Hinglish parser, and all 8 prompt injections in `twiggy_genie_v1/restaurants.json`.

### End-to-End Eval Suite (M6)
With the server running (`npm run start --workspace=@twiggy/server`) and `GROQ_API_KEY` or `GOOGLE_GENERATIVE_AI_API_KEY` set:
```bash
npm run evals
```
Runs 25 intents (configurable up to all 40 via `--limit 40`) from `twiggy_genie_v1/intents.json` end-to-end against `POST /api/eval/token` and `POST /mcp`, saving full traces to `eval-results/latest.json`.

#### Verified Benchmark Results (25 Intents, Live MCP + Supabase)

| Metric | v1 Baseline (8 intents, Gemini 2.5 Flash-Lite) | v2 Hardened (25 intents, Groq `openai/gpt-oss-20b`) |
| :--- | :--- | :--- |
| Intents Evaluated | 8 (stopped by 20 RPD free-tier cap) | 25 |
| Task Success Rate | 6/8 (75.0%) | **21/25 (84.0%)** |
| Constraint Violations (Diet / Allergen / Budget / Injection / Unconfirmed Order) | 0/8 (0.0%) | **0/25 (0.0%)** |
| Average Tool Calls / Intent | 0.75 | 1.56 |
| Average / P95 Latency | 5,921 ms / 11,354 ms | 23,130 ms / 70,312 ms (includes Groq 8k TPM pacing) |
| Total / Avg Est. Cost | $0.0040 ($0.00050/intent) | $0.0693 ($0.00277/intent) |

#### Eval Failure Analysis (v1 -> v2)
- **What failed in v1:** Intent `#2` ("get me a light jain lunch") and Intent `#5` ("order 10 paneer biryanis for the office") called `search_restaurants` once and stopped to list restaurants instead of completing `add_to_cart` -> `preview_order`, so no itemized confirmation preview was shown.
- **What we changed:**
  1. Tightened the Ask-vs-Act system prompt (`apps/web/src/app/api/chat/route.ts` and `scripts/run-evals.ts`) so actionable ordering intents complete `search_restaurants` -> `add_to_cart` -> `preview_order` in one turn while still refusing to call `place_order` before explicit `"yes"` confirmation.
  2. Compacted MCP JSON tool outputs (`apps/server/src/mcp/server.ts`) and trimmed default search results (`limit: 3`, 2 sample dishes) to cut per-step prompt tokens by ~55%.
- **Result in v2:** Intent `#2` moved from FAIL (1 tool) to PASS (3 tools: `search_restaurants`, `add_to_cart`, `preview_order`), raising overall task success to **21/25 (84.0%)** with **0/25 constraint violations**. Remaining 4 failures were honest edge cases: `#5` (no literal "paneer biryani" dish in Pune, so the agent safely asked instead of fabricating), `#7` and `#8` (occasional malformed tool-call JSON from the 20B model), and `#15` (listed biryani options before previewing).

---

## Bonus Features Included
- **Hinglish Ordering:** Natural support for Hinglish queries (`teekha`, `meetha`, `bina pyaaz lehsun`, `sasta`, `jaldi`).
- **Voice Ordering (Speech In & Out):** Browser Web Speech API microphone input and toggleable voice readback in Genie.
- **Time-of-Day & Live Weather Suggestions:** Open-Meteo live city weather + IST meal-period context surfaced in Genie's header and prompt.
- **Preference Memory (G2) & Live SSE Order Tracking (G3):** Past-order "your usual" quick reorders and real-time order progress pushed over Server-Sent Events.

---

## Live Deployment & Test Logins
- **Genie Web App:** `https://twiggy-genie-seven-beta.vercel.app`
- **Backend + Remote MCP Server:** `https://twiggy-genie-server-efqe.onrender.com` (also proxied at `https://twiggy-genie-seven-beta.vercel.app/mcp` and `/api/eval/token`)
- **Demo Account:** `demo@twiggy.app` / `twiggy123` (Bengaluru, `veg`, allergen `peanut`, budget ₹500)

## Feature Status

| Requirement | Status | Implementation |
| :--- | :--- | :--- |
| M1 Auth & Profile | Complete | Email/password signup & login, per-user Bearer tokens (`api_tokens`), `POST /api/eval/token`, full per-user cart/order isolation |
| M2 Commerce API & Simulator | Complete | 120 restaurants (`R001`–`R120`), 3,000 dishes (`D0001`–`D3000`), Haversine ETA, closed-restaurant blocking, timestamp-driven lifecycle simulator |
| M3 Remote MCP Server (`/mcp`) | Complete | Stateless Streamable HTTP with all 8 required tools + `update_cart_item`/`clear_cart`, single-use 5-min SHA-256 `confirmation_id` |
| M4 Genie Web Agent | Complete | Streaming chat via Vercel AI SDK connected directly to `/mcp`, multi-turn cart edits, clarifying questions, preview-before-order |
| M5 Code-Level Guardrails | Complete | Allergen firewall (structured + dish-name scan), diet matrix, > ₹2,000 high-value re-confirmation, 2-layer prompt injection defense |
| M6 Reproducible Evals | Complete | `scripts/run-evals.ts` verified across 25 intents (84.0% task success, 0% constraint violations) |
| G1–G3 Good to Have | Complete | Collapsible tool-call trace, past-order preference memory, SSE live order tracking |
| Bonus Features | Complete | Hinglish ordering, Web Speech voice I/O, live Open-Meteo weather + IST time-of-day suggestions |

## AI Usage Log
- **Development Assistance:** Used an AI coding assistant (Antigravity) for monorepo scaffolding, Drizzle schema generation, guardrail unit tests, eval harness iteration, and UI refinement; all architectural decisions, guardrail invariants, schema design, and live deployment debugging (CORS preflight with credentials, Supabase IPv4 Session Pooler, Groq 8k TPM per-step retry pacing) were reviewed, tested, and verified end-to-end.
- **Runtime Models:** Genie and `scripts/run-evals.ts` support Groq (`openai/gpt-oss-20b`) and Google Gemini (`gemini-2.5-flash-lite`) via Vercel AI SDK connected to the live `/mcp` Streamable HTTP server.
