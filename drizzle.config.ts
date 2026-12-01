import "dotenv/config";
import { defineConfig } from "drizzle-kit";

// Used by `npm run db:generate` (creates SQL migration files in ./drizzle
// from db/schema.ts). Applying migrations is done by scripts/migrate.mjs,
// which also runs inside the production container.
export default defineConfig({
  dialect: "postgresql",
  schema: "./db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
});
