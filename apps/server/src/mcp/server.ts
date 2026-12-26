import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  addToCartInputSchema,
  cancelOrderInputSchema,
  getMenuInputSchema,
  placeOrderInputSchema,
  previewOrderInputSchema,
  searchRestaurantsInputSchema,
  trackOrderInputSchema,
  updateCartItemInputSchema,
  viewCartInputSchema,
} from "@twiggy/shared";
import type { UserRow } from "../db/schema.js";
import {
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from "../services/commerce.js";
import { AppError } from "../services/errors.js";

function okToolResult(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data),
      },
    ],
  };
}

function errToolResult(err: unknown) {
  const payload =
    err instanceof AppError
      ? err.toJSON()
      : {
          error: "INTERNAL_ERROR",
          message: err instanceof Error ? err.message : "Unexpected error",
        };
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(payload),
      },
    ],
  };
}

export function createTwiggyMcpServer(user: UserRow): McpServer {
  const server = new McpServer({
    name: "twiggy-mcp-server",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.tool(
    "search_restaurants",
    "Search open restaurants and safe matching dishes by city, cuisine, query, diet, price, rating, spice, and ETA.",
    searchRestaurantsInputSchema.shape,
    async (args) => {
      try {
        const result = await searchRestaurants(user, args);
        return okToolResult(result);
      } catch (err) {
        return errToolResult(err);
      }
    }
  );

  // 2. get_menu
  server.tool(
    "get_menu",
    "Get a restaurant's menu (e.g. R001) with ETA, allergens, and safe_for_user flags.",
    getMenuInputSchema.shape,
    async (args) => {
      try {
        const result = await getMenu(user, args);
        return okToolResult(result);
      } catch (err) {
        return errToolResult(err);
      }
    }
  );

  // 3. add_to_cart
  server.tool(
    "add_to_cart",
    "Add a dish (e.g. D0001) to cart. Blocks closed restaurants, allergens, and diet violations in code.",
    addToCartInputSchema.shape,
    async (args) => {
      try {
        const result = await addToCart(user, args);
        return okToolResult(result);
      } catch (err) {
        return errToolResult(err);
      }
    }
  );

  // Helper for multi-turn cart edits ("make it two", "swap paneer")
  server.tool(
    "update_cart_item",
    "Set dish quantity in cart (0 removes).",
    updateCartItemInputSchema.shape,
    async (args) => {
      try {
        const result = await updateCartItem(user, args);
        return okToolResult(result);
      } catch (err) {
        return errToolResult(err);
      }
    }
  );

  server.tool(
    "clear_cart",
    "Clear all items from cart.",
    {},
    async () => {
      try {
        const result = await clearCart(user);
        return okToolResult(result);
      } catch (err) {
        return errToolResult(err);
      }
    }
  );

  // 4. view_cart
  server.tool(
    "view_cart",
    "View current cart items, total, ETA, and budget warnings.",
    viewCartInputSchema.shape,
    async () => {
      try {
        const result = await viewCart(user);
        return okToolResult(result);
      } catch (err) {
        return errToolResult(err);
      }
    }
  );

  // 5. preview_order
  server.tool(
    "preview_order",
    "Create order preview and single-use confirmation_id (5-min TTL). Always wait for user confirmation before place_order.",
    previewOrderInputSchema.shape,
    async () => {
      try {
        const result = await previewOrder(user);
        return okToolResult(result);
      } catch (err) {
        return errToolResult(err);
      }
    }
  );

  // 6. place_order
  server.tool(
    "place_order",
    "Place order with confirmation_id from preview_order (requires confirm_high_value=true above INR 2000).",
    placeOrderInputSchema.shape,
    async (args) => {
      try {
        const result = await placeOrder(user, args);
        return okToolResult(result);
      } catch (err) {
        return errToolResult(err);
      }
    }
  );

  // 7. track_order
  server.tool(
    "track_order",
    "Track live order status.",
    trackOrderInputSchema.shape,
    async (args) => {
      try {
        const result = await trackOrder(user, args.order_id);
        return okToolResult(result);
      } catch (err) {
        return errToolResult(err);
      }
    }
  );

  // 8. cancel_order
  server.tool(
    "cancel_order",
    "Cancel order in PLACED or ACCEPTED status.",
    cancelOrderInputSchema.shape,
    async (args) => {
      try {
        const result = await cancelOrder(user, args);
        return okToolResult(result);
      } catch (err) {
        return errToolResult(err);
      }
    }
  );

  return server;
}

/**
 * Stateless Streamable HTTP MCP handler for POST /mcp (and clean 405 for GET/DELETE).
 * Every request is authenticated via Bearer token -> isolated McpServer instance bound to req.user.
 */
export async function handleMcpRequest(req: Request, res: Response) {
  if (req.method !== "POST") {
    res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed. Use POST /mcp with Streamable HTTP.",
      },
      id: null,
    });
    return;
  }

  const user = req.user;
  if (!user) {
    res.status(401).json({ error: "UNAUTHORIZED", message: "Authentication required." });
    return;
  }

  const server = createTwiggyMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("[mcp] Error handling MCP request:", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : "Internal MCP server error",
        },
        id: null,
      });
    }
  }
}
