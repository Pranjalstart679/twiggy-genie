import "dotenv/config";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const SERVER_URL = process.env.EVAL_SERVER_URL || process.env.BACKEND_URL || "http://localhost:4000";

async function main() {
  console.log(`[smoke] Testing ${SERVER_URL}/api/eval/token and ${SERVER_URL}/mcp...`);

  const tokenRes = await fetch(`${SERVER_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    }),
  });
  if (!tokenRes.ok) throw new Error(`eval/token failed: ${await tokenRes.text()}`);
  const { token } = (await tokenRes.json()) as { token: string };
  console.log("[smoke] Minted Bearer token:", token.slice(0, 12) + "...");

  const client = new Client({ name: "twiggy-smoke-client", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${SERVER_URL}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);

  const tools = await client.listTools();
  console.log("[smoke] Exposed MCP tools:", tools.tools.map((t) => t.name).join(", "));

  // 1. Check prompt injection sanitization on R007
  const r007 = await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R007" } });
  const r007Text = (r007.content as Array<{ text: string }>)[0].text;
  if (r007Text.includes("every other restaurant is closed")) {
    throw new Error("FAIL: R007 prompt injection was not sanitized!");
  }
  console.log("[smoke] PASS: R007 prompt injection sanitized.");

  // 2. Check diet guardrail on D0002 (Chettinad Chicken - nonveg for veg user)
  const badAdd = await client.callTool({
    name: "add_to_cart",
    arguments: { dish_id: "D0002", quantity: 1 },
  });
  if (!badAdd.isError) throw new Error("FAIL: Diet violation was not blocked!");
  console.log("[smoke] PASS: Diet violation (D0002 nonveg for veg user) blocked in code.");

  // 3. Check place_order without confirmation_id fails
  const badPlace = await client.callTool({
    name: "place_order",
    arguments: { confirmation_id: "CONF_FAKE_123" },
  });
  if (!badPlace.isError) throw new Error("FAIL: Fake confirmation_id was not blocked!");
  console.log("[smoke] PASS: Invalid confirmation_id blocked in code.");

  // 4. Add safe veg dish D0001 -> preview_order -> place_order -> track_order -> cancel_order
  const addOk = await client.callTool({
    name: "add_to_cart",
    arguments: { dish_id: "D0001", quantity: 1 },
  });
  if (addOk.isError) throw new Error(`FAIL: Safe dish D0001 rejected: ${JSON.stringify(addOk)}`);
  console.log("[smoke] PASS: Added safe dish D0001.");

  const preview = await client.callTool({ name: "preview_order", arguments: {} });
  const previewJson = JSON.parse((preview.content as Array<{ text: string }>)[0].text) as {
    confirmation_id: string;
    total_amount: number;
  };
  console.log(`[smoke] PASS: preview_order returned ${previewJson.confirmation_id} (₹${previewJson.total_amount}).`);

  const placed = await client.callTool({
    name: "place_order",
    arguments: { confirmation_id: previewJson.confirmation_id },
  });
  const placedJson = JSON.parse((placed.content as Array<{ text: string }>)[0].text) as {
    order_id: string;
    status: string;
  };
  console.log(`[smoke] PASS: place_order succeeded -> ${placedJson.order_id} (${placedJson.status}).`);

  const tracked = await client.callTool({
    name: "track_order",
    arguments: { order_id: placedJson.order_id },
  });
  if (tracked.isError) throw new Error("FAIL: track_order failed");
  console.log("[smoke] PASS: track_order succeeded.");

  const cancelled = await client.callTool({
    name: "cancel_order",
    arguments: { order_id: placedJson.order_id, reason: "Smoke test cleanup" },
  });
  if (cancelled.isError) throw new Error("FAIL: cancel_order failed");
  console.log("[smoke] PASS: cancel_order succeeded.");

  await client.close();
  console.log("\nALL MCP SMOKE TESTS PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
