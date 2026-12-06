"use server";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { type ActionState, fromZodError, notAllowed } from "@/lib/action-state";
import { getCurrentUser, isManager } from "@/lib/dal";
import { log } from "@/lib/log";

const newUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(120),
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  role: z.enum(["manager", "staff"]),
  password: z.string().min(8, "Use at least 8 characters."),
});

export async function createUser(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const me = await getCurrentUser();
  if (!isManager(me)) return notAllowed;

  const parsed = newUserSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  const existing = await db.query.users.findFirst({
    columns: { id: true },
    where: eq(users.email, parsed.data.email),
  });
  if (existing) {
    return {
      ok: false,
      fieldErrors: { email: ["That email is already used."] },
    };
  }

  const { password, ...rest } = parsed.data;
  const [created] = await db
    .insert(users)
    .values({ ...rest, passwordHash: await bcrypt.hash(password, 10) })
    .returning({ id: users.id });
  log.info("user created", {
    event: "user_created",
    byUserId: me.id,
    userId: created.id,
    role: rest.role,
  });
  refresh();
  return { ok: true, message: `Created an account for ${rest.name}.` };
}

export async function setUserRole(
  id: number,
  role: "manager" | "staff",
): Promise<ActionState> {
  const me = await getCurrentUser();
  if (!isManager(me)) return notAllowed;
  if (id === me.id) {
    return { ok: false, message: "You can't change your own role." };
  }
  await db.update(users).set({ role }).where(eq(users.id, id));
  log.info("user role changed", {
    event: "user_role_changed",
    byUserId: me.id,
    userId: id,
    role,
  });
  refresh();
  return { ok: true, message: "Role updated." };
}

export async function setUserActive(
  id: number,
  active: boolean,
): Promise<ActionState> {
  const me = await getCurrentUser();
  if (!isManager(me)) return notAllowed;
  if (id === me.id) {
    return { ok: false, message: "You can't deactivate yourself." };
  }
  await db.update(users).set({ active }).where(eq(users.id, id));
  log.info(active ? "user reactivated" : "user deactivated", {
    event: active ? "user_reactivated" : "user_deactivated",
    byUserId: me.id,
    userId: id,
  });
  refresh();
  return {
    ok: true,
    message: active ? "User reactivated." : "User deactivated.",
  };
}
