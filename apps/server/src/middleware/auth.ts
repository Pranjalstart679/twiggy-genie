import type { NextFunction, Request, Response } from "express";
import type { UserRow } from "../db/schema.js";
import { authenticateBearerToken } from "../services/auth.js";

declare global {
  namespace Express {
    interface Request {
      user?: UserRow;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    // Support Bearer header OR ?token= query param for EventSource (SSE) connections
    const authHeader =
      req.headers.authorization ??
      (typeof req.query.token === "string" ? `Bearer ${req.query.token}` : undefined);
    req.user = await authenticateBearerToken(authHeader);
    next();
  } catch (err) {
    next(err);
  }
}
