"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { categories, items, stockMovements } from "@/db/schema";
import { type ActionState, fromZodError, notAllowed } from "@/lib/action-state";
import { getCurrentUser, isManager } from "@/lib/dal";

const optionalId = z.preprocess(
  (v) => (v === "" || v === "none" || v == null ? null : v),
  z.coerce.number().int().positive().nullable(),
);

const itemSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  sku: z
    .string()
    .trim()
    .max(40)
    .transform((v) => v || null),
  unit: z.string().trim().min(1, "Unit is required.").max(20),
  categoryId: optionalId,
  supplierId: optionalId,
  parLevel: z.coerce.number().min(0, "Par level can't be negative."),
  costPerUnit: z.coerce.number().min(0, "Cost can't be negative."),
});

function isUniqueViolation(error: unknown) {
  const code =
    (error as { code?: string })?.code ??
    (error as { cause?: { code?: string } })?.cause?.code;
  return code === "23505";
}

export async function createItem(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!isManager(user)) return notAllowed;

  const parsed = itemSchema
    .extend({
      quantityOnHand: z.coerce.number().min(0, "Quantity can't be negative."),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  try {
    await db.transaction(async (tx) => {
      const [item] = await tx
        .insert(items)
        .values(parsed.data)
        .returning({ id: items.id });
      if (parsed.data.quantityOnHand > 0) {
        await tx.insert(stockMovements).values({
          itemId: item.id,
          change: parsed.data.quantityOnHand,
          reason: "initial",
          userId: user.id,
          note: "Opening stock",
        });
      }
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, fieldErrors: { sku: ["That SKU is already used."] } };
    }
    throw error;
  }

  refresh();
  return { ok: true, message: `Added ${parsed.data.name}.` };
}

export async function updateItem(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!isManager(user)) return notAllowed;

  const id = Number(formData.get("id"));
  const parsed = itemSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  try {
    await db
      .update(items)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(items.id, id));
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, fieldErrors: { sku: ["That SKU is already used."] } };
    }
    throw error;
  }

  refresh();
  return { ok: true, message: `Saved ${parsed.data.name}.` };
}

export async function deleteItem(id: number): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!isManager(user)) return notAllowed;
  try {
    await db.delete(items).where(eq(items.id, id));
  } catch {
    return {
      ok: false,
      message:
        "This item is on a purchase order, so it can't be deleted. Remove it from the order first.",
    };
  }
  redirect("/inventory");
}

const adjustSchema = z.object({
  itemId: z.coerce.number().int().positive(),
  mode: z.enum(["add", "remove", "set"]),
  quantity: z.coerce.number().min(0, "Quantity can't be negative."),
  note: z
    .string()
    .trim()
    .max(200)
    .transform((v) => v || null),
});

/** Any logged-in user (staff included) can adjust stock, e.g. after a count or for waste. */
export async function adjustStock(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  const parsed = adjustSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  const { itemId, mode, quantity, note } = parsed.data;

  const result = await db.transaction(async (tx) => {
    // Lock the row so two people adjusting at once can't lose an update.
    const [item] = await tx
      .select({ quantityOnHand: items.quantityOnHand, unit: items.unit })
      .from(items)
      .where(eq(items.id, itemId))
      .for("update");
    if (!item) return { ok: false, message: "Item not found." } as const;

    const change =
      mode === "add"
        ? quantity
        : mode === "remove"
          ? -quantity
          : quantity - item.quantityOnHand;
    if (item.quantityOnHand + change < 0) {
      return {
        ok: false,
        message: `Only ${item.quantityOnHand} ${item.unit} on hand.`,
      } as const;
    }
    if (change === 0) return { ok: true, message: "No change." } as const;

    await tx
      .update(items)
      .set({
        quantityOnHand: sql`${items.quantityOnHand} + ${change}`,
        updatedAt: new Date(),
      })
      .where(eq(items.id, itemId));
    await tx.insert(stockMovements).values({
      itemId,
      change,
      reason: "adjustment",
      userId: user.id,
      note,
    });
    return { ok: true, message: "Stock updated." } as const;
  });

  if (result.ok) refresh();
  return result;
}

const categorySchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(60),
});

export async function createCategory(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!isManager(user)) return notAllowed;
  const parsed = categorySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error);
  try {
    await db.insert(categories).values(parsed.data);
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, fieldErrors: { name: ["That category exists."] } };
    }
    throw error;
  }
  refresh();
  return { ok: true, message: `Added category ${parsed.data.name}.` };
}
