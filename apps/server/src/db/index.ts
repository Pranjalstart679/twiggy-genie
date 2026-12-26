import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.js";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.warn("[db] DATABASE_URL is not set. Database operations will fail until configured.");
}

export const pool = new Pool({
  connectionString,
  max: 10,
  ssl: connectionString?.includes("neon.tech") || connectionString?.includes("supabase")
    ? { rejectUnauthorized: false }
    : undefined,
});

export const db = drizzle(pool, { schema });
export { schema };
