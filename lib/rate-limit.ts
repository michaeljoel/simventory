import "server-only";

/*
 * Counts failed logins per key (IP + email) in this container's memory.
 * With one ECS task that's every login; with several, each task counts its
 * own, so the real limit is MAX_FAILURES × the number of tasks. A deploy
 * starts a fresh container, which resets the counts.
 */
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_KEYS = 10_000; // bounds memory if someone sprays many emails

type Entry = { failures: number; resetAt: number };
const attempts = new Map<string, Entry>();

function current(key: string, now: number): Entry | undefined {
  const entry = attempts.get(key);
  if (entry && entry.resetAt <= now) {
    attempts.delete(key);
    return undefined;
  }
  return entry;
}

/** Minutes until this key may try again, or 0 if it isn't locked out. */
export function lockedOutMinutes(key: string, now = Date.now()): number {
  const entry = current(key, now);
  if (!entry || entry.failures < MAX_FAILURES) return 0;
  return Math.ceil((entry.resetAt - now) / 60_000);
}

export function recordFailure(key: string, now = Date.now()) {
  const entry = current(key, now);
  if (entry) {
    entry.failures += 1;
    return;
  }
  if (attempts.size >= MAX_KEYS) {
    for (const [k, e] of attempts) if (e.resetAt <= now) attempts.delete(k);
    // Still full: drop the oldest entry (Maps keep insertion order).
    if (attempts.size >= MAX_KEYS) {
      const oldest = attempts.keys().next().value;
      if (oldest !== undefined) attempts.delete(oldest);
    }
  }
  attempts.set(key, { failures: 1, resetAt: now + WINDOW_MS });
}

export function clearFailures(key: string) {
  attempts.delete(key);
}
