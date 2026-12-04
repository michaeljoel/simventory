import { and, asc, eq, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../../db/schema";

const { purchaseOrders, purchaseOrderLines, suppliers } = schema;

export type OverdueOrder = {
  purchaseOrderId: number;
  supplier: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  orderedAt: string;
  daysWaiting: number;
  lines: number;
  total: number;
};

export type FollowUpResult = {
  overdueDays: number;
  overdue: OverdueOrder[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

export async function handler(): Promise<FollowUpResult> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");

  const overdueDays = Number(process.env.OVERDUE_DAYS ?? 3);
  if (!Number.isInteger(overdueDays) || overdueDays < 0) {
    throw new Error("OVERDUE_DAYS must be a whole number, 0 or more.");
  }

  const client = postgres(url, { max: 1, connect_timeout: 10 });
  const db = drizzle({ client, schema });

  try {
    const now = Date.now();
    const cutoff = new Date(now - overdueDays * DAY_MS);

    const rows = await db
      .select({
        id: purchaseOrders.id,
        orderedAt: purchaseOrders.orderedAt,
        supplier: suppliers.name,
        contactName: suppliers.contactName,
        phone: suppliers.phone,
        email: suppliers.email,
        lines:
          sql<number>`(select count(*) from ${purchaseOrderLines} where ${purchaseOrderLines.purchaseOrderId} = ${purchaseOrders.id})`.mapWith(
            Number,
          ),
        total:
          sql<number>`(select coalesce(sum(${purchaseOrderLines.quantity} * ${purchaseOrderLines.unitCost}), 0) from ${purchaseOrderLines} where 
            ${purchaseOrderLines.purchaseOrderId} = 
            ${purchaseOrders.id})`.mapWith(Number),
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
      .where(
        and(
          eq(purchaseOrders.status, "ordered"),
          lte(purchaseOrders.orderedAt, cutoff),
        ),
      )
      .orderBy(asc(purchaseOrders.orderedAt));

    const overdue = rows.map((r) => {
      const orderAt = r.orderedAt ?? new Date(now);
      return {
        purchaseOrderId: r.id,
        supplier: r.supplier,
        contactName: r.contactName,
        phone: r.phone,
        email: r.email,
        orderedAt: orderAt.toISOString(),
        daysWaiting: Math.floor((now - orderAt.getTime()) / DAY_MS),
        lines: r.lines,
        total: r.total,
      };
    });

    const result = { overdueDays, overdue };
    console.log(JSON.stringify(result));
    return result;
  } finally {
    await client.end();
  }
}
