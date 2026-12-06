/*
 * One JSON object per line on stdout/stderr. ECS sends each line to CloudWatch
 * Logs, where Logs Insights and metric filters can read the fields by name.
 *
 * Never pass passwords, cookies, session data or DATABASE_URL in `fields`.
 */
type Level = "info" | "warn" | "error";
type Fields = Record<string, unknown>;

function write(level: Level, msg: string, fields?: Fields) {
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    msg,
    ...fields,
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

/** Turns a thrown value into loggable fields. */
export function errorFields(error: unknown): Fields {
  if (!(error instanceof Error)) return { error: clean(String(error)) };
  const cause = error.cause instanceof Error ? error.cause : undefined;
  return {
    error: clean(error.message),
    errorName: error.name,
    // The underlying reason, e.g. "getaddrinfo ENOTFOUND ..." under "Failed query".
    cause: cause ? clean(cause.message) : undefined,
  };
}

// Drizzle puts the query's parameters in its error message ("params: ...").
// They can be emails or password hashes, so cut them off, and cap the length.
function clean(message: string) {
  return message.split("\nparams:")[0].slice(0, 500);
}

export const log = {
  info: (msg: string, fields?: Fields) => write("info", msg, fields),
  warn: (msg: string, fields?: Fields) => write("warn", msg, fields),
  error: (msg: string, fields?: Fields) => write("error", msg, fields),
};
