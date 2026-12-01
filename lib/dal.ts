import "server-only";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import { type Role, users } from "@/db/schema";
import { getSession } from "./session";

/*
 * Data Access Layer: the single place that decides who the current user is.
 * Every page, query and Server Action goes through these helpers, so
 * authorization is enforced next to the data, not only in the UI.
 */

export type CurrentUser = {
  id: number;
  name: string;
  email: string;
  role: Role;
};

/**
 * Returns the logged-in user, or redirects to /login.
 * Wrapped in React `cache` so it hits the database at most once per request.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser> => {
  const session = await getSession();
  if (!session.userId) redirect("/login");

  const user = await db.query.users.findFirst({
    columns: { id: true, name: true, email: true, role: true, active: true },
    where: eq(users.id, session.userId),
  });
  if (!user || !user.active) redirect("/login");

  return { id: user.id, name: user.name, email: user.email, role: user.role };
});

export function isManager(user: CurrentUser) {
  return user.role === "manager";
}

/** For manager-only pages: sends staff back to the dashboard. */
export async function requireManagerPage(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!isManager(user)) redirect("/dashboard");
  return user;
}
