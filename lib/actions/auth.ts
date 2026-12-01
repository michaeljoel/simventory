"use server";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { type ActionState, fromZodError } from "@/lib/action-state";
import { getSession } from "@/lib/session";

const loginSchema = z.object({
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  password: z.string().min(1, "Enter your password."),
});

export async function login(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fromZodError(parsed.error);

  const user = await db.query.users.findFirst({
    where: eq(users.email, parsed.data.email),
  });
  const valid =
    user?.active &&
    (await bcrypt.compare(parsed.data.password, user.passwordHash));
  if (!user || !valid) {
    return { ok: false, message: "Incorrect email or password." };
  }

  const session = await getSession();
  session.userId = user.id;
  await session.save();
  redirect("/dashboard");
}

export async function logout() {
  const session = await getSession();
  session.destroy();
  redirect("/login");
}
