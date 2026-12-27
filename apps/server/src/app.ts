import "dotenv/config";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { handleMcpRequest } from "./mcp/server.js";
import { requireAuth } from "./middleware/auth.js";
import { apiRouter } from "./routes/api.js";
import { AppError } from "./services/errors.js";

export function createApp() {
  const app = express();

  const rawCors = process.env.CORS_ORIGIN?.trim();
  const corsOrigin =
    !rawCors || rawCors === "*"
      ? true
      : rawCors.split(",").map((s) => s.trim()).filter(Boolean);

  app.use(
    cors({
      origin: corsOrigin,
      credentials: true,
      exposedHeaders: ["Mcp-Session-Id"],
    })
  );
  app.use(express.json({ limit: "2mb" }));

  // Commerce REST API + POST /api/eval/token
  app.use("/api", apiRouter);

  // Remote Streamable HTTP MCP Endpoint (per-user Bearer auth)
  app.all("/mcp", requireAuth, handleMcpRequest);

  // Root health info
  app.get("/", (_req, res) => {
    res.json({
      name: "Twiggy Genie Commerce API & Remote MCP Server",
      endpoints: {
        health: "GET /api/health",
        eval_token: "POST /api/eval/token",
        mcp: "POST /mcp (Bearer token required)",
      },
    });
  });

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json(err.toJSON());
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({
        error: "VALIDATION_ERROR",
        message: "Invalid request payload",
        details: err.flatten(),
      });
      return;
    }
    console.error("[server] Unhandled error:", err);
    res.status(500).json({
      error: "INTERNAL_SERVER_ERROR",
      message: err instanceof Error ? err.message : "Unexpected server error",
    });
  });

  return app;
}
