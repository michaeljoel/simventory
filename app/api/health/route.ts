import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { errorFields, log } from "@/lib/log";

/*
 * GET /api/health: used by Docker healthchecks and the AWS load balancer.
 * 200 = the app is up and can reach the database. 503 = it can't.
 * No login required (proxy.ts skips this path).
 */
export async function GET() {
  // Always run at request time (never prerendered at build, when there's no database).
  await connection();
  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "ok", database: "up" });
  } catch (error) {
    log.error("health check failed", {
      event: "health_failed",
      ...errorFields(error),
    });
    return Response.json(
      { status: "error", database: "down" },
      { status: 503 },
    );
  }
}
