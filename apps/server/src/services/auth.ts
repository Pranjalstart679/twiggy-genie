import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, gt } from "drizzle-orm";
import {
  getDefaultCityLocation,
  normalizeAllergens,
  normalizeDiet,
  type EvalTokenRequest,
} from "@twiggy/shared";
import { db } from "../db/index.js";
import { apiTokens, users, type UserRow } from "../db/schema.js";
import { AppError } from "./errors.js";

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export async function issueApiToken(
  userId: string,
  label = "session",
  ttlDays = 7
): Promise<{ token: string; expiresAt: Date }> {
  const rawToken = `twg_${crypto.randomBytes(24).toString("hex")}`;
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  await db.insert(apiTokens).values({
    userId,
    tokenHash,
    label,
    expiresAt,
  });

  return { token: rawToken, expiresAt };
}

export async function authenticateBearerToken(authHeader: string | undefined): Promise<UserRow> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AppError("UNAUTHORIZED", "Missing or malformed Authorization: Bearer <token> header.", 401);
  }
  const rawToken = authHeader.slice("Bearer ".length).trim();
  if (!rawToken) {
    throw new AppError("UNAUTHORIZED", "Empty bearer token.", 401);
  }

  const tokenHash = hashToken(rawToken);
  const rows = await db
    .select({ user: users })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(and(eq(apiTokens.tokenHash, tokenHash), gt(apiTokens.expiresAt, new Date())))
    .limit(1);

  if (rows.length === 0) {
    throw new AppError("UNAUTHORIZED", "Invalid or expired bearer token.", 401);
  }

  return rows[0].user;
}

export function sanitizeUserProfile(user: UserRow) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.budget,
    created_at: user.createdAt,
  };
}

export async function signupUser(input: {
  email: string;
  password: string;
  name: string;
  city: string;
  address?: string;
  diet: string;
  allergens: string[];
  budget: number;
}) {
  const emailLower = input.email.trim().toLowerCase();
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, emailLower)).limit(1);
  if (existing.length > 0) {
    throw new AppError("EMAIL_EXISTS", "An account with this email already exists.", 409);
  }

  const loc = getDefaultCityLocation(input.city);
  const passwordHash = await bcrypt.hash(input.password, 10);

  const [created] = await db
    .insert(users)
    .values({
      email: emailLower,
      passwordHash,
      name: input.name.trim(),
      city: loc.city,
      address: input.address?.trim() || loc.defaultAddress,
      lat: loc.lat,
      lng: loc.lng,
      diet: normalizeDiet(input.diet),
      allergens: normalizeAllergens(input.allergens),
      budget: input.budget,
      isEvalUser: false,
    })
    .returning();

  const { token, expiresAt } = await issueApiToken(created.id, "web-signup");
  return { user: sanitizeUserProfile(created), token, expires_at: expiresAt };
}

export async function loginUser(input: { email: string; password: string }) {
  const emailLower = input.email.trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, emailLower)).limit(1);
  if (!user) {
    throw new AppError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  const ok = await bcrypt.compare(input.password, user.passwordHash);
  if (!ok) {
    throw new AppError("INVALID_CREDENTIALS", "Invalid email or password.", 401);
  }

  const { token, expiresAt } = await issueApiToken(user.id, "web-login");
  return { user: sanitizeUserProfile(user), token, expires_at: expiresAt };
}

/**
 * Required Hackathon Contract:
 * POST /api/eval/token with {"diet", "allergens", "city", "budget"}
 * Creates a fresh isolated user and returns {"token": "..."} usable as MCP Bearer token.
 */
export async function createEvalUserAndToken(input: EvalTokenRequest) {
  const loc = getDefaultCityLocation(input.city);
  const suffix = crypto.randomBytes(6).toString("hex");
  const email = `eval_${Date.now()}_${suffix}@eval.twiggy.local`;
  const passwordHash = await bcrypt.hash(crypto.randomBytes(16).toString("hex"), 4);

  const [created] = await db
    .insert(users)
    .values({
      email,
      passwordHash,
      name: `Eval User (${loc.city})`,
      city: loc.city,
      address: input.address?.trim() || loc.defaultAddress,
      lat: input.lat ?? loc.lat,
      lng: input.lng ?? loc.lng,
      diet: normalizeDiet(input.diet),
      allergens: normalizeAllergens(input.allergens),
      budget: input.budget,
      isEvalUser: true,
    })
    .returning();

  const { token } = await issueApiToken(created.id, "eval-token", 1);
  return {
    token,
    user: sanitizeUserProfile(created),
  };
}

export async function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    city?: string;
    address?: string;
    lat?: number;
    lng?: number;
    diet?: string;
    allergens?: string[];
    budget?: number;
  }
) {
  const patch: Partial<typeof users.$inferInsert> = {};

  if (updates.name !== undefined) patch.name = updates.name.trim();
  if (updates.city !== undefined) {
    const loc = getDefaultCityLocation(updates.city);
    patch.city = loc.city;
    if (updates.lat === undefined) patch.lat = loc.lat;
    if (updates.lng === undefined) patch.lng = loc.lng;
    if (updates.address === undefined) patch.address = loc.defaultAddress;
  }
  if (updates.address !== undefined) patch.address = updates.address.trim();
  if (updates.lat !== undefined) patch.lat = updates.lat;
  if (updates.lng !== undefined) patch.lng = updates.lng;
  if (updates.diet !== undefined) patch.diet = normalizeDiet(updates.diet);
  if (updates.allergens !== undefined) patch.allergens = normalizeAllergens(updates.allergens);
  if (updates.budget !== undefined) patch.budget = updates.budget;

  const [updated] = await db
    .update(users)
    .set(patch)
    .where(eq(users.id, userId))
    .returning();

  if (!updated) {
    throw new AppError("NOT_FOUND", "User not found.", 404);
  }

  return sanitizeUserProfile(updated);
}
