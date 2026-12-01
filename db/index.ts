import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/*
 * The connection string comes ONLY from the DATABASE_URL environment variable,
 * so the same container image works on your laptop, in Docker Compose and on AWS.
 *
 *   local:  postgres://simventory:simventory@localhost:5432/simventory
 *   RDS:    postgres://USER:PASSWORD@xxxx.rds.amazonaws.com:5432/simventory?sslmode=require
 *
 * postgres.js connects lazily (on the first query), so importing this file
 * during `next build` does not need a database.
 */

// Keep one pool across hot reloads in development.
const globalForDb = globalThis as unknown as { pg?: postgres.Sql };

const client =
  globalForDb.pg ??
  postgres(process.env.DATABASE_URL ?? "", {
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    // Fargate tasks get replaced often; don't hold dead sockets forever.
    idle_timeout: 30,
    connect_timeout: 10,
  });

if (process.env.NODE_ENV !== "production") globalForDb.pg = client;

export const db = drizzle({ client, schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
