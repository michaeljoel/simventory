import type { Instrumentation } from "next";
import { errorFields, log } from "@/lib/log";

/*
 * Called by Next.js for every error it catches on the server: in a page,
 * a Route Handler, a Server Action or the proxy. Writes one JSON line so
 * CloudWatch can count it (OPERATIONS.md, Lesson 7).
 *
 * request.headers is deliberately NOT logged: it contains the session cookie.
 */
export const onRequestError: Instrumentation.onRequestError = (
  error,
  request,
  context,
) => {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? String(error.digest)
      : undefined;

  log.error("request failed", {
    event: "request_error",
    method: request.method,
    path: request.path.split("?")[0], // the query string can hold search text
    routePath: context.routePath,
    routeType: context.routeType,
    digest,
    ...errorFields(error),
  });
};
