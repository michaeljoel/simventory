"use server";

import { and, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import {
  items,
  type PoStatus,
  purchaseOrderLines,
  purchaseOrders,
  stockMovements,
} from "@/db/schema";
import { type ActionState, fromZodError, notAllowed } from "@/lib/action-state";
import { getCurrentUser, isManager } from "@/lib/dal";

const lineSchema = z.object({
  itemId: z.coerce.number().int().positive(),
  quantity: z.coerce.number().positive("Quantity must be more than 0."),
  unitCost: z.coerce.number().min(0, "Cost can't be negative."),
});

const orderSchema = z.object({
  supplierId: z.coerce.number().int().positive("Choose a supplier."),
  notes: z
    .string()
    .trim()
    .max(500)
    .transform((v) => v || null),
  lines: z.array(lineSchema).min(1, "Add at least one item to the order."),
});

/**
 * The form sends parallel fields (itemId, quantity, unitCost) for each line.
 * Lines with an empty or zero quantity are skipped.
 */
function readLines(formData: FormData) {
  const ids = formData.getAll("itemId");
  const qtys = formData.getAll("quantity");
  const costs = formData.getAll("unitCost");
  return ids
    .map((itemId, i) => ({ itemId, quantity: qtys[i], unitCost: costs[i] }))
    .filter((l) => Number(l.quantity) > 0);
}

export async function createPurchaseOrder(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!isManager(user)) return notAllowed;

  const parsed = orderSchema.safeParse({
    supplierId: formData.get("supplierId"),
    notes: formData.get("notes") ?? "",
    lines: readLines(formData),
  });
  if (!parsed.success) return fromZodError(parsed.error);

  const po = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(purchaseOrders)
      .values({
        supplierId: parsed.data.supplierId,
        notes: parsed.data.notes,
        createdBy: user.id,
      })
      .returning({ id: purchaseOrders.id });
    await tx
      .insert(purchaseOrderLines)
      .values(
        parsed.data.lines.map((l) => ({ ...l, purchaseOrderId: created.id })),
      );
    return created;
  });

  redirect(`/orders/${po.id}`);
}

/** Moves an order from one status to another, only if it's still in `from`. */
async function transition(
  id: number,
  from: PoStatus,
  to: PoStatus,
  extra: Partial<typeof purchaseOrders.$inferInsert> = {},
) {
  const updated = await db
    .update(purchaseOrders)
    .set({ status: to, ...extra })
    .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.status, from)))
    .returning({ id: purchaseOrders.id });
  return updated.length > 0;
}

export async function markOrdered(id: number): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!isManager(user)) return notAllowed;
  const ok = await transition(id, "draft", "ordered", {
    orderedAt: new Date(),
  });
  if (!ok) return { ok: false, message: "Only draft orders can be sent." };
  refresh();
  return { ok: true, message: "Order marked as sent to the supplier." };
}

export async function cancelOrder(id: number): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!isManager(user)) return notAllowed;
  const ok =
    (await transition(id, "draft", "cancelled")) ||
    (await transition(id, "ordered", "cancelled"));
  if (!ok) return { ok: false, message: "This order can't be cancelled." };
  refresh();
  return { ok: true, message: "Order cancelled." };
}

/**
 * Staff can receive deliveries. In one transaction this marks the order as
 * received, adds each line's quantity to stock and writes a stock movement per line.
 */
export async function receiveOrder(id: number): Promise<ActionState> {
  const user = await getCurrentUser();

  const result = await db.transaction(async (tx) => {
    const [po] = await tx
      .update(purchaseOrders)
      .set({ status: "received", receivedAt: new Date() })
      .where(
        and(eq(purchaseOrders.id, id), eq(purchaseOrders.status, "ordered")),
      )
      .returning({ id: purchaseOrders.id });
    if (!po) return false;

    const lines = await tx
      .select()
      .from(purchaseOrderLines)
      .where(eq(purchaseOrderLines.purchaseOrderId, id));

    for (const line of lines) {
      await tx
        .update(items)
        .set({
          quantityOnHand: sql`${items.quantityOnHand} + ${line.quantity}`,
          // Keep the item's cost in line with the latest price paid.
          costPerUnit: line.unitCost,
          updatedAt: new Date(),
        })
        .where(eq(items.id, line.itemId));
      await tx.insert(stockMovements).values({
        itemId: line.itemId,
        change: line.quantity,
        reason: "received",
        purchaseOrderId: id,
        userId: user.id,
        note: `PO #${id}`,
      });
    }
    return true;
  });

  if (!result) {
    return { ok: false, message: "Only sent orders can be received." };
  }
  refresh();
  return { ok: true, message: "Delivery received. Stock updated." };
}
