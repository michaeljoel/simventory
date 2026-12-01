"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { suppliers } from "@/db/schema";
import { type ActionState, fromZodError, notAllowed } from "@/lib/action-state";
import { getCurrentUser, isManager } from "@/lib/dal";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const supplierSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  contactName: optionalText(120),
  phone: optionalText(40),
  email: z
    .string()
    .trim()
    .transform((v) => v || null)
    .pipe(z.email("Enter a valid email address.").nullable()),
  notes: optionalText(500),
});

export async function saveSupplier(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!isManager(user)) return notAllowed;

  const parsed = supplierSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  const id = Number(formData.get("id")) || null;
  if (id) {
    await db.update(suppliers).set(parsed.data).where(eq(suppliers.id, id));
  } else {
    await db.insert(suppliers).values(parsed.data);
  }

  refresh();
  return {
    ok: true,
    message: `${id ? "Saved" : "Added"} ${parsed.data.name}.`,
  };
}

export async function deleteSupplier(id: number): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!isManager(user)) return notAllowed;
  try {
    await db.delete(suppliers).where(eq(suppliers.id, id));
  } catch {
    return {
      ok: false,
      message: "This supplier has purchase orders, so it can't be deleted.",
    };
  }
  refresh();
  return { ok: true, message: "Supplier deleted." };
}
