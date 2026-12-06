import "server-only";
import { headers } from "next/headers";

/**
 * The client's IP address as the load balancer saw it.
 *
 * The ALB appends the address it received the request from to the END of
 * X-Forwarded-For. Anything before that came from the client and can be faked.
 */
export async function clientIp(): Promise<string> {
  const forwarded = (await headers()).get("x-forwarded-for");
  const last = forwarded?.split(",").at(-1)?.trim();
  return last || "unknown";
}
