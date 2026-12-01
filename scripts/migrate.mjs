// Applies the SQL migrations in ./drizzle to the database in DATABASE_URL.
//
//   Locally:        npm run db:migrate          (reads .env)
//   In a container: node scripts/migrate.mjs    (reads real env vars)
//
// Plain JavaScript on purpose: it runs with `node` alone, so it works inside
// the production image, where TypeScript tooling isn't installed.
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const client = postgres(url, { max: 1, onnotice: () => {} });

try {
  console.log("Running migrations…");
  await migrate(drizzle({ client }), { migrationsFolder });
  console.log("Migrations complete.");
} catch (error) {
  console.error("Migration failed:", error);
  process.exitCode = 1;
} finally {
  await client.end();
}
