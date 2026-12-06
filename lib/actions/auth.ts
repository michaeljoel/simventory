"use server";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { type ActionState, fromZodError } from "@/lib/action-state";
import { clientIp } from "@/lib/client-ip";
import { log } from "@/lib/log";
import {
  clearFailures,
  lockedOutMinutes,
  recordFailure,
} from "@/lib/rate-limit";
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

  const { email } = parsed.data;
  const ip = await clientIp();
  const key = `${ip}|${email}`;

  const wait = lockedOutMinutes(key);
  if (wait > 0) {
    log.warn("login blocked", { event: "login_blocked", email, ip });
    return {
      ok: false,
      message: `Too many failed attempts. Try again in ${wait} minute${wait === 1 ? "" : "s"}.`,
    };
  }

  const user = await db.query.users.findFirst({
    where: eq(users.email, email),
  });
  const valid =
    user?.active &&
    (await bcrypt.compare(parsed.data.password, user.passwordHash));
  if (!user || !valid) {
    recordFailure(key);
    log.warn("login failed", { event: "login_failed", email, ip });
    return { ok: false, message: "Incorrect email or password." };
  }

  clearFailures(key);
  const session = await getSession();
  session.userId = user.id;
  await session.save();
  log.info("login succeeded", {
    event: "login_succeeded",
    userId: user.id,
    ip,
  });
  redirect("/dashboard");
}

export async function logout() {
  const session = await getSession();
  log.info("logout", { event: "logout", userId: session.userId });
  session.destroy();
  redirect("/login");
}
