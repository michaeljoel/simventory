import "server-only";
import { getIronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import { connection } from "next/server";

export const SESSION_COOKIE = "simventory_session";

export type SessionData = {
  userId?: number;
};

function sessionOptions(): SessionOptions {
  const password = process.env.SESSION_PASSWORD;
  if (!password || password.length < 32) {
    throw new Error(
      "SESSION_PASSWORD must be set to a string of at least 32 characters.",
    );
  }
  return {
    cookieName: SESSION_COOKIE,
    password,
    ttl: 60 * 60 * 12, // 12 hours: one long restaurant shift
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      // Secure cookies are only sent over HTTPS. Leave COOKIE_SECURE unset
      // while serving over plain HTTP (localhost, or an ALB without a certificate).
      secure: process.env.COOKIE_SECURE === "true",
    },
  };
}

/** Reads (and lets you modify) the encrypted session cookie. */
export async function getSession() {
  // Checking the cookie compares its expiry with the current time, so it
  // must only happen during a real request, never while Next prerenders or
  // prefetches a page ahead of time.
  await connection();
  return getIronSession<SessionData>(await cookies(), sessionOptions());
}
