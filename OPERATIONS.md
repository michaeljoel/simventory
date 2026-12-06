# Logging, alerts, security and costs for Simventory

This guide teaches you to **run** Simventory, not just deploy it. You'll make the app write logs a machine can read, get an email when it starts failing, close the security gaps that are still open, and set a budget that matches what the app really costs. You write the code and run the commands yourself. Each lesson has:

- **Why**: the idea behind the step
- **Your task**: what to build or run
- **Hints**: nudges, not answers
- **Check it works**: how you know you're done
- **Reference solution**: collapsed. Try first, then peek if you're stuck.

When you're finished, you hear about a problem from an email, not from a user: errors, an unhealthy app, a burst of failed logins, a failed reminder job, or a bill that's growing faster than it should.

```
                                   AWS (your account)
  app container ──stdout──▶ CloudWatch Logs /ecs/simventory ──metric filters──▶ AppErrors, FailedLogins ─┐
  Lambda functions ───────▶ CloudWatch Logs /aws/lambda/...      Lambda metrics: Errors ─────────────────┤
  load balancer ──────────────────────────────────────────────▶ ALB metrics: 5xx, requests, unhealthy ───┤
                                                                                                          ▼
                                                             CloudWatch alarms ──▶ SNS simventory-alerts ──email──▶ you
  AWS Budgets / Cost Anomaly Detection ──────────────────────────────────────────────────────────email──▶ you
```

**Commands are shown for PowerShell on Windows**, as in the other guides.

---

## Contents

- [Where you are now](#where-you-are-now)
- [Before you start](#before-you-start)
- [Lesson 1: Operations in 10 minutes](#lesson-1-operations-in-10-minutes)
- [Lesson 2: Keep logs for a while, not forever](#lesson-2-keep-logs-for-a-while-not-forever)
- [Lesson 3: Structured logs from the app](#lesson-3-structured-logs-from-the-app)
- [Lesson 4: Log who did what, and find it again](#lesson-4-log-who-did-what-and-find-it-again)
- [Lesson 5: An alerts topic](#lesson-5-an-alerts-topic)
- [Lesson 6: Alarm on a high error rate](#lesson-6-alarm-on-a-high-error-rate)
- [Lesson 7: Alarm on app and function errors](#lesson-7-alarm-on-app-and-function-errors)
- [Lesson 8: Harden the app](#lesson-8-harden-the-app)
- [Lesson 9: Harden the AWS account](#lesson-9-harden-the-aws-account)
- [Lesson 10: A budget that fits](#lesson-10-a-budget-that-fits)
- [Lesson 11 (stretch): Pause it when you're not using it](#lesson-11-stretch-pause-it-when-youre-not-using-it)
- [Lesson 12 (stretch): HTTPS with your own domain](#lesson-12-stretch-https-with-your-own-domain)
- [Lesson 13: Costs, cleanup and troubleshooting](#lesson-13-costs-cleanup-and-troubleshooting)

---

## Where you are now

The other three guides already covered a lot of this. Here's what was in place on **6 December 2026**, checked against the code and the AWS account:

| Area | Already done | Still to do | Lessons |
|---|---|---|---|
| **Logging** | The app's output goes to CloudWatch Logs (`/ecs/simventory`), and so does each Lambda function's. The pipeline prints the migrate task's logs. | Every log group is kept **forever**. The app logs almost nothing: one `console.error` in `/api/health`. Nothing is in a format you can search or count, and nothing records logins or changes to users. | 2, 3, 4 |
| **Security** | Firewalls chained ALB → app → database; RDS private and encrypted; secrets in Secrets Manager; GitHub deploys with OIDC instead of stored keys; the container runs as a non-root user; ECR tags can't be overwritten; an httpOnly session cookie; bcrypt password hashes; every Server Action checks the role on the server; MFA on the root account; no production npm packages with known vulnerabilities. | **Plain HTTP**: passwords and session cookies cross the internet unencrypted. **No limit on login attempts.** No security headers. No MFA on your IAM user. ECR doesn't scan images. RDS can be deleted with one click and keeps backups for only 1 day. | 8, 9, 12 |
| **Budget** | A $10 monthly budget (alerts at 85% and 100% actual, 100% forecast), a "zero spend" budget, and Cost Anomaly Detection with a daily email. | **$10 is far below the real cost.** Usage is about **$1.18 a day, around $35 a month**. Credits pay for it now, but the budget counts usage before credits, so it will pass $10 around 9 December and keep alerting. The zero-spend budget has already fired. | 10, 11 |
| **Error alerts** | A failed reminder job emails the SNS topic. A failed deploy turns the pipeline red. | **No alarms at all.** If the live app starts throwing errors, or its health check fails, nobody is told. | 5, 6, 7 |

---

## Before you start

You need:

- The AWS side of [CONTAINERIZE.md](CONTAINERIZE.md) running: the `simventory-service` behind `simventory-alb`, and RDS.
- The pipeline from [PIPELINE.md](PIPELINE.md). The code changes in Lessons 3, 4 and 8 ship with a `git push`.
- Optionally the functions from [SERVERLESS.md](SERVERLESS.md). Lesson 7 alarms on them; skip those two alarms if you didn't build them.
- The local database running (`docker compose up -d db`), so you can try the code changes with `npm run dev` first.

Check:

```powershell
aws sts get-caller-identity                     # your account number
aws ecs describe-services --cluster simventory --services simventory-service --query "services[0].runningCount"   # 1
aws logs describe-log-groups --query "logGroups[].[logGroupName,retentionInDays]" --output table
```

The last command shows `None` under retention for every group. That's Lesson 2.

> **Cost.** Almost everything here is free: the first 10 alarm metrics, 10 custom metrics, 5 GB of log data and 1,000 SNS emails a month. [Lesson 13](#rough-costs) has the details. The one thing that costs real money is the optional domain in Lesson 12.

---

## Lesson 1: Operations in 10 minutes

**Why:** So far you've watched the app by opening it in a browser. That only works while you're looking. "Operations" means the app tells you when something is wrong, and when it does, you can find out why.

Key words:

| Term | Meaning | Simventory example |
|---|---|---|
| **Log group** | Where one source's log lines are stored in CloudWatch | `/ecs/simventory` |
| **Log stream** | One sender inside a group, such as one container | `ecs/app/<task-id>` |
| **Retention** | How long CloudWatch keeps lines before deleting them. The default is forever. | 30 days |
| **Structured log** | Each line is a JSON object with named fields, not free text | `{"level":"error","msg":"request failed","path":"/orders"}` |
| **Logs Insights** | A query language for searching and counting log lines | `filter level = "error" \| stats count(*) by path` |
| **Metric** | A number measured over time | the ALB's `HTTPCode_Target_5XX_Count` per 5 minutes |
| **Metric filter** | Turns matching log lines into a metric: "count the lines where `level` is `error`" | `Simventory/AppErrors` |
| **Alarm** | Watches one metric (or a formula of several) and changes state when it crosses a threshold | "5xx rate above 5%" |
| **Alarm states** | `OK`, `ALARM`, or `INSUFFICIENT_DATA` (not enough data to decide) | |
| **Period / evaluation periods / datapoints to alarm** | How long each measurement is, how many recent ones the alarm looks at, and how many of those must be bad | 5 minutes; the last 3; 2 of them bad |
| **Missing data** | What an alarm does when there are no datapoints, such as no requests at night | `notBreaching`: treat it as fine |
| **SNS topic** | A mailing list for machines: alarms publish to it, and subscribers get an email | `simventory-alerts` |

**What each layer can see:**

| Source | Sees | Misses |
|---|---|---|
| ALB metrics | every request, its status code, healthy and unhealthy targets | *why* a request failed. It also misses errors on pages that had already started streaming with a `200` ([Lesson 6](#lesson-6-alarm-on-a-high-error-rate)). |
| App logs | the error message, the page, the user, logins | requests that never reached the app |
| Lambda metrics | each run's success or failure | |
| Budgets | money | everything else |

Each layer covers what the others miss, which is why you'll use all of them.

**Your task:** open **CloudWatch → Log groups → `/ecs/simventory`**, pick the newest stream, and read the last few lines. You'll see Next's startup lines and little else. That's what Lessons 3 and 4 change.

---

## Lesson 2: Keep logs for a while, not forever

**Why:** By default CloudWatch keeps every log line forever. Two problems with that:

- **Privacy.** From Lesson 4 on, the logs contain email addresses and IP addresses. Keep personal data only as long as you need it.
- **Clutter and a little money.** Storage costs $0.03 per GB a month. Your logs are tiny, so the cost is cents, but it never stops growing. Ingestion (getting lines in, $0.50 per GB after the free 5 GB) is where log costs actually come from, and retention doesn't change that. Lesson 3 keeps the volume small.

**Your task:**

1. Set retention:

   | Log group | Keep for | Why |
   |---|---|---|
   | `/ecs/simventory` | **30 days** | long enough to look into last month's problem |
   | `/aws/lambda/simventory-followup` | **14 days** | one line a day; the email itself is the record |
   | `/aws/lambda/simventory-followup-notify` | **14 days** | |

2. Delete any log group that nothing writes to any more. The account has an empty `/ecs/subtle-app-m05fhl`, left over from an earlier experiment. Check that it's empty first (**Stored bytes: 0**).

**Hints:**
- Console: **CloudWatch → Log groups**, tick a group → **Actions → Edit retention setting**.
- CLI: `aws logs put-retention-policy --log-group-name <name> --retention-in-days 30`. Only certain values are allowed (1, 3, 5, 7, 14, 30, 60, 90, …).
- In Git Bash, a path like `/ecs/simventory` gets turned into a Windows path. Prefix the command with `MSYS_NO_PATHCONV=1`, or use PowerShell.

**Check it works:** the `describe-log-groups` command from [Before you start](#before-you-start) shows `30`, `14` and `14`, and the stale group is gone.

<details>
<summary>Reference solution</summary>

```powershell
aws logs put-retention-policy --log-group-name /ecs/simventory --retention-in-days 30
aws logs put-retention-policy --log-group-name /aws/lambda/simventory-followup --retention-in-days 14
aws logs put-retention-policy --log-group-name /aws/lambda/simventory-followup-notify --retention-in-days 14
aws logs delete-log-group --log-group-name /ecs/subtle-app-m05fhl
```
</details>

---

## Lesson 3: Structured logs from the app

**Why:** When the app fails today, Next prints an error with its stack trace across many lines. CloudWatch stores **each line as a separate entry**, so one error becomes a dozen fragments that no filter can count reliably. Writing **one JSON object per line** fixes that:

```json
{"time":"2026-12-06T06:41:16.403Z","level":"error","msg":"request failed","event":"request_error","method":"GET","path":"/dashboard","routeType":"render","digest":"3286057301","error":"Failed query: select ...","cause":"getaddrinfo ENOTFOUND db"}
```

CloudWatch understands JSON lines, so Logs Insights can filter on `level` or `path`, and a metric filter can count errors ([Lesson 7](#lesson-7-alarm-on-app-and-function-errors)).

Next.js also offers a hook for exactly this: an **`instrumentation.ts`** file in the project root can export **`onRequestError`**, which Next calls for every error it catches on the server, whether in a page, a Route Handler, a Server Action or the proxy. (This project's Next version documents it in `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/instrumentation.md`.)

**Your task:**

1. Write **`lib/log.ts`**, a tiny logger. Export `log.info`, `log.warn` and `log.error`, each taking a message and optional fields. Each writes **one line** of JSON with `time`, `level`, `msg` and the fields, via `console.log` / `console.warn` / `console.error`.
2. In the same file, export **`errorFields(error: unknown)`**, which turns a thrown value into safe fields: the message, the error's name, and the message of its `cause` if it has one.
3. Create **`instrumentation.ts`** in the project root that exports `onRequestError`. It logs one error line with `method`, `path` (without the query string), `routePath`, `routeType`, `digest` and `errorFields(error)`.
4. In **`app/api/health/route.ts`**, replace the `console.error` with your logger.

**Never log:** passwords, the session cookie, `request.headers` (it contains the cookie), `DATABASE_URL`, or anything from `process.env`. Once a secret is in CloudWatch, everyone who can read the logs can read the secret, for as long as the retention lasts.

**Hints:**
- `JSON.stringify` escapes newlines inside strings, so a multi-line error message still produces one line.
- **Drizzle error messages contain the query's parameters**, after a line starting with `params:`. For a failed login query that's an email address; for a failed `createUser` it includes the **password hash**. Cut the message at `"\nparams:"`, and cap its length at a few hundred characters.
- Often the useful part is the `cause`: "Failed query" says little, while the cause says `getaddrinfo ENOTFOUND` or `password authentication failed`.
- The `onRequestError` type is `Instrumentation.onRequestError`, imported with `import type { Instrumentation } from "next"`. `error` is `unknown`, so narrow it before reading `digest`.
- Use the `@/lib/log` import alias, as the rest of the app does.
- Next keeps printing its own multi-line error as well. That's fine: your JSON line is the one you'll search and count.
- `npm run typecheck` and `npm run lint` must pass before you push.

**Check it works:**
- Locally, with `npm run dev` running, stop the database (`docker compose stop db`) and open <http://localhost:3000/api/health>. The terminal shows a `{"level":"error","msg":"health check failed",...}` line. Start the database again.
- Still logged in, stop the database again and open the dashboard. You'll see `"msg":"request failed"` lines with `"routeType":"render"`. **Expect several lines for one page load:** Next reports the error once for each part of the page (each `<Suspense>` boundary) that hit it. They share the same `digest`, which is how you tell it's one failure. Lesson 7's thresholds allow for this.
- None of the lines contains `params:`, a cookie, or a password hash.
- After you push and the pipeline deploys: **CloudWatch → Log groups → `/ecs/simventory`** shows the same JSON lines from production when something fails.

<details>
<summary>Reference solution: lib/log.ts</summary>

```ts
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
```
</details>

<details>
<summary>Reference solution: instrumentation.ts</summary>

```ts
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
```
</details>

<details>
<summary>Reference solution: the change to app/api/health/route.ts</summary>

```ts
import { errorFields, log } from "@/lib/log";
```

```ts
  } catch (error) {
    log.error("health check failed", {
      event: "health_failed",
      ...errorFields(error),
    });
    return Response.json(
```
</details>

---

## Lesson 4: Log who did what, and find it again

**Why:** Errors aren't the only thing worth recording. For a system with logins and roles, you want an **audit trail**: who logged in, who failed to, and who changed whose account. If a staff account is ever misused, or someone tries passwords against the login page, this is how you find out. With JSON lines and Logs Insights, finding out takes one query.

**Your task:**

1. Write **`lib/client-ip.ts`**, exporting `clientIp()`, which returns the visitor's IP address from the `x-forwarded-for` header.
2. In **`lib/actions/auth.ts`**, log:
   - `login_failed` (level `warn`), with the email that was tried and the IP
   - `login_succeeded` (level `info`), with the user's ID and the IP
   - `logout` (level `info`), with the user's ID
3. In **`lib/actions/users.ts`**, log `user_created`, `user_role_changed`, `user_deactivated` and `user_reactivated`, each with `byUserId` (the manager who did it), `userId`, and the new role where there is one.
4. Put each event's name in a field called **`event`**. Metric filters and queries match on it.
5. Deploy, then save two **Logs Insights** queries (below).

**Hints:**
- `import { headers } from "next/headers"`, then `(await headers()).get("x-forwarded-for")`. Mark the file `import "server-only"`.
- **Which address to trust:** `x-forwarded-for` is a comma-separated list. The ALB **appends** the address the request came from to the **end** of it. Anything before that was sent by the client, and anyone can type anything there. So take the **last** entry. Locally there's no ALB, so fall back to `"unknown"`.
- Log the email on a failed login (you need it to spot someone trying passwords against one account), but **never the password**, not even a wrong one: people often type a password that's right for a different site.
- `createUser` doesn't know the new user's ID. Add `.returning({ id: users.id })` to the insert.
- Log after the database change succeeds, not before. Otherwise the trail says something happened when it didn't.

**Logs Insights:** **CloudWatch → Logs Insights**, select `/ecs/simventory`, paste a query, **Run query**, then **Save** it. JSON fields like `level` and `event` are recognised automatically.

**Check it works:**
- Log in with a wrong password, then the right one, then log out. Locally, the terminal shows `login_failed`, `login_succeeded` and `logout` lines. No password appears anywhere.
- As a manager, change a staff member's role and back. You see two `user_role_changed` lines with your user ID as `byUserId`.
- In production, the saved query **Failed logins by IP** lists your test attempts. (The IP is your home connection's public address.)

<details>
<summary>Reference solution: lib/client-ip.ts</summary>

```ts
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
```
</details>

<details>
<summary>Reference solution: the changes to lib/actions/users.ts</summary>

```ts
import { log } from "@/lib/log";
```

In `createUser`:

```ts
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
```

In `setUserRole`, after the update:

```ts
  log.info("user role changed", {
    event: "user_role_changed",
    byUserId: me.id,
    userId: id,
    role,
  });
```

In `setUserActive`, after the update:

```ts
  log.info(active ? "user reactivated" : "user deactivated", {
    event: active ? "user_reactivated" : "user_deactivated",
    byUserId: me.id,
    userId: id,
  });
```
</details>

The reference `lib/actions/auth.ts` is in [Lesson 8](#lesson-8-harden-the-app), which adds the login limit to the same function. If you're doing this lesson on its own, add just the `log.*` lines and the `clientIp()` call.

<details>
<summary>Reference solution: two saved queries</summary>

**Errors, newest first:**

```
fields @timestamp, path, routeType, error, cause, digest
| filter level = "error"
| sort @timestamp desc
| limit 50
```

**Failed logins by IP:**

```
filter event = "login_failed"
| stats count(*) as failures, count_distinct(email) as accounts by ip
| sort failures desc
```

One IP trying many accounts is someone guessing. Many failures on one account from different IPs is someone targeting that person.
</details>

---

## Lesson 5: An alerts topic

**Why:** Alarms need somewhere to send their emails. You already have the SNS topic `simventory-followup`, but the managers get that one. Alerts are for **you**, the person who runs the system, so they get a topic of their own.

**Your task:**

1. **SNS → Topics → Create topic:** Standard, name **`simventory-alerts`**.
2. **Create subscription:** protocol **Email**, your address. **Confirm** it from the email.

**Hints:**
- Until you click the confirmation link, the subscription shows **Pending confirmation** and nothing is delivered. Check your spam folder.
- Test it: **Publish message** on the topic page, any subject and body.

**Check it works:** the test message arrives, and the subscription's status is **Confirmed**.

<details>
<summary>Reference solution: the same with the CLI</summary>

```powershell
$TOPIC = (aws sns create-topic --name simventory-alerts --query TopicArn --output text)
aws sns subscribe --topic-arn $TOPIC --protocol email --notification-endpoint you@example.com
# ...click the link in the email, then:
aws sns publish --topic-arn $TOPIC --subject "Test" --message "Alerts work."
```
</details>

---

## Lesson 6: Alarm on a high error rate

**Why:** This is the alarm you asked for: tell me when a meaningful share of requests fail. The load balancer counts every request and every response code for free, so start there.

**Alarm on the rate, not the count.** "More than 5 errors" means one thing at 10 requests and something else at 10,000. "More than 5% of requests failed" means the same at any traffic level. One exception: at night, 1 failure out of 2 requests is 50%. So the rate only counts when there were at least **20 requests** in the period.

You'll build three alarms:

| Alarm | Metric (namespace `AWS/ApplicationELB`) | Fires when | Catches |
|---|---|---|---|
| `simventory-5xx-rate` | `HTTPCode_Target_5XX_Count` ÷ `RequestCount` | above **5%**, with at least 20 requests, in **2 of the last 3** five-minute periods | the app answering with 500/503: failing Server Actions, and `/api/health` with the database down |
| `simventory-alb-5xx` | `HTTPCode_ELB_5XX_Count` | **5 or more** in 5 minutes | the ALB itself answering 502/503/504 because no healthy task responded |
| `simventory-unhealthy` | `UnHealthyHostCount` (per target group) | **above 0** for 3 minutes in a row | a task failing its health checks |

**One thing the ALB can't see:** a page that streams. Simventory's pages send their shell straight away with **HTTP 200**, then stream the data in. If the data then fails, the status code is already sent, so the ALB records a success. Those errors only show up in the app's logs, which is why [Lesson 7](#lesson-7-alarm-on-app-and-function-errors) also counts error lines.

**Your task:** create the three alarms, each sending **both** its alarm and its OK notification to `simventory-alerts`, so you also hear when it recovers. Treat missing data as **not breaching**: no requests at 3 a.m. is fine.

**Hints:**
- The metrics' dimensions are the **end** of the ARNs, not the names:
  - `LoadBalancer` = `app/simventory-alb/<id>`
  - `TargetGroup` = `targetgroup/simventory-tg/<id>`

  Get them with `aws elbv2 describe-load-balancers --names simventory-alb --query "LoadBalancers[0].LoadBalancerArn"` and `aws elbv2 describe-target-groups --names simventory-tg --query "TargetGroups[0].TargetGroupArn"`. `UnHealthyHostCount` needs **both** dimensions.
- The rate is a **metric math** alarm. In the console: **CloudWatch → Alarms → Create alarm → Select metric**, add both metrics with the statistic **Sum** and a period of **5 minutes**, then **Add math → Start with empty expression**. Untick the two raw metrics so only the expression is graphed, and select the expression as the alarm's metric.
- **`HTTPCode_Target_5XX_Count` probably isn't in the list.** The console only shows metrics that received data in the last two weeks, and the ALB publishes nothing for a 5xx count until a 5xx happens. A healthy app has none, and the same goes for `HTTPCode_ELB_5XX_Count`. CloudWatch still accepts an alarm on a metric with no data. Select `RequestCount` under **Per AppELB Metrics**, open the **Source** tab, copy its line in `"metrics"`, and change the metric name in the copy:

  ```json
  "metrics": [
      [ "AWS/ApplicationELB", "RequestCount", "LoadBalancer", "app/simventory-alb/<id>" ],
      [ "AWS/ApplicationELB", "HTTPCode_Target_5XX_Count", "LoadBalancer", "app/simventory-alb/<id>" ]
  ],
  ```

  Click **Update**. Both metrics now appear under **Graphed metrics**, where you set their statistic, period and IDs. The CLI doesn't have this problem, because it never checks whether a metric has data.
- The expression: `IF(requests >= 20, 100 * FILL(errors, 0) / requests, 0)`, where `errors` and `requests` are the IDs you gave the two metrics. `FILL(errors, 0)` matters because when there are no 5xx responses, the metric has **no datapoints at all**, not zeros.
- On the CLI, metric math goes in a JSON file passed as `--metrics file://...`. The CLI reference has the format.
- Test the email without breaking anything: `aws cloudwatch set-alarm-state --alarm-name simventory-5xx-rate --state-value ALARM --state-reason "Testing"`. The alarm goes back to `OK` at its next evaluation, within about 5 minutes, and you get both emails.

**Check it works:**
- **CloudWatch → Alarms** lists three alarms, all `OK` (or `Insufficient data` for the first few minutes).
- `set-alarm-state` on each one produces an "ALARM" email, then an "OK" email.
- **For real (optional):** scale the service to 0 tasks (`aws ecs update-service --cluster simventory --service simventory-service --desired-count 0`), and load the app a few times. The ALB answers 503 and `simventory-alb-5xx` fires within about 5 minutes. Set the count back to `1`.

<details>
<summary>Reference solution: the three alarms with the CLI</summary>

```powershell
$TOPIC = (aws sns list-topics --query "Topics[?ends_with(TopicArn, ':simventory-alerts')].TopicArn | [0]" --output text)
$LB = (aws elbv2 describe-load-balancers --names simventory-alb --query "LoadBalancers[0].LoadBalancerArn" --output text) -replace '^.*:loadbalancer/', ''
$TG = (aws elbv2 describe-target-groups --names simventory-tg --query "TargetGroups[0].TargetGroupArn" --output text) -replace '^.*:', ''
"$LB  /  $TG"     # app/simventory-alb/...  /  targetgroup/simventory-tg/...
```

Save as `error-rate.json`, with your `LoadBalancer` value in both places:

```json
[
  {
    "Id": "errors",
    "MetricStat": {
      "Metric": {
        "Namespace": "AWS/ApplicationELB",
        "MetricName": "HTTPCode_Target_5XX_Count",
        "Dimensions": [{ "Name": "LoadBalancer", "Value": "app/simventory-alb/<id>" }]
      },
      "Period": 300,
      "Stat": "Sum"
    },
    "ReturnData": false
  },
  {
    "Id": "requests",
    "MetricStat": {
      "Metric": {
        "Namespace": "AWS/ApplicationELB",
        "MetricName": "RequestCount",
        "Dimensions": [{ "Name": "LoadBalancer", "Value": "app/simventory-alb/<id>" }]
      },
      "Period": 300,
      "Stat": "Sum"
    },
    "ReturnData": false
  },
  {
    "Id": "rate",
    "Expression": "IF(requests >= 20, 100 * FILL(errors, 0) / requests, 0)",
    "Label": "5xx error rate (%)",
    "ReturnData": true
  }
]
```

```powershell
aws cloudwatch put-metric-alarm --alarm-name simventory-5xx-rate `
  --alarm-description "More than 5% of requests to the app returned a 5xx" `
  --metrics file://error-rate.json --comparison-operator GreaterThanThreshold --threshold 5 `
  --evaluation-periods 3 --datapoints-to-alarm 2 --treat-missing-data notBreaching `
  --alarm-actions $TOPIC --ok-actions $TOPIC

aws cloudwatch put-metric-alarm --alarm-name simventory-alb-5xx `
  --alarm-description "The load balancer itself returned 5xx: no healthy task answered" `
  --namespace AWS/ApplicationELB --metric-name HTTPCode_ELB_5XX_Count --dimensions "Name=LoadBalancer,Value=$LB" `
  --statistic Sum --period 300 --evaluation-periods 1 --threshold 5 --comparison-operator GreaterThanOrEqualToThreshold `
  --treat-missing-data notBreaching --alarm-actions $TOPIC --ok-actions $TOPIC

aws cloudwatch put-metric-alarm --alarm-name simventory-unhealthy `
  --alarm-description "A task is failing the load balancer's health checks" `
  --namespace AWS/ApplicationELB --metric-name UnHealthyHostCount `
  --dimensions "Name=LoadBalancer,Value=$LB" "Name=TargetGroup,Value=$TG" `
  --statistic Maximum --period 60 --evaluation-periods 3 --threshold 0 --comparison-operator GreaterThanThreshold `
  --treat-missing-data notBreaching --alarm-actions $TOPIC --ok-actions $TOPIC
```

The backtick at the end of a line continues a PowerShell command on the next line. It must be the very last character, with no space after it.
</details>

---

## Lesson 7: Alarm on app and function errors

**Why:** Lesson 6 watches HTTP status codes. Lesson 3 gave you something better for the errors the status code hides: an `"level":"error"` line for **every** error the app catches. A **metric filter** counts those lines, and an alarm watches the count. The same trick counts failed logins. And the two Lambda functions publish an `Errors` metric of their own.

| Alarm | Metric | Fires when |
|---|---|---|
| `simventory-app-errors` | `Simventory/AppErrors`, from lines matching `{ $.level = "error" }` in `/ecs/simventory` | **10 or more** in 5 minutes |
| `simventory-failed-logins` | `Simventory/FailedLogins`, from lines matching `{ $.event = "login_failed" }` | **20 or more** in 5 minutes |
| `simventory-followup-errors` | `AWS/Lambda` `Errors`, `FunctionName=simventory-followup` | **1 or more** in 5 minutes |
| `simventory-notify-errors` | `AWS/Lambda` `Errors`, `FunctionName=simventory-followup-notify` | **1 or more** in 5 minutes |

**Why 10 and not 1?** One broken page logs several error lines ([Lesson 3](#lesson-3-structured-logs-from-the-app)), and the health check runs every 30 seconds from both the ALB and the container, so a database outage logs about 4 lines a minute on its own. 10 in 5 minutes means "something is really wrong", not "one person hit one bug". Adjust it once you've seen your normal level in Logs Insights.

**Why alarm on the follow-up function when it already emails on failure?** That email goes to the managers' topic, and it only arrives after all the retries. The notify function has **no failure destination** at all, so if it breaks, the reminder silently stops coming.

**Your task:**

1. Create the two **metric filters** on `/ecs/simventory`: metric namespace `Simventory`, metric value `1`.
2. Test each pattern against sample lines **before** relying on it (hint below).
3. Create the four alarms, sending alarm and OK notifications to `simventory-alerts`, with missing data treated as not breaching.

**Hints:**
- Console: **CloudWatch → Log groups → `/ecs/simventory` → Metric filters → Create metric filter**. The **Test pattern** box there takes pasted log lines.
- CLI: `aws logs test-metric-filter --filter-pattern ... --log-event-messages '<line 1>' '<line 2>'` prints which lines match.
- A JSON pattern only matches lines that **are** JSON. Next's own startup and error text never matches, which is what you want.
- Leave the filter's **default value** empty. A metric filter publishes nothing when nothing matches, and "missing data = not breaching" covers that. (With a default value of 0, it publishes a datapoint for every batch of log lines instead.)
- **PowerShell and embedded quotes:** Windows PowerShell 5.1 drops the `"` inside arguments like `'{ $.level = "error" }'` when it calls `aws`. Put the filter in a JSON file and use `aws logs put-metric-filter --cli-input-json file://...`, as the reference does.
- Each metric filter's metric counts as one custom metric; the first 10 are free. Alarms are billed per metric they watch, and the first 10 are free too. After this lesson you're at 8: the rate alarm uses 2, and the other six use 1 each.

**Check it works:**
- **Metric filters** lists two filters on `/ecs/simventory`.
- Log in with a wrong password 20 times within 5 minutes on the live app (or temporarily lower the threshold to 3). `simventory-failed-logins` fires. If you've done Lesson 8, the login limit blocks you after 5 tries on one account, but blocked attempts aren't counted as failures. Use a few different email addresses to reach 20.
- Invoke the notify function with an event it can't handle: `aws lambda invoke --function-name simventory-followup-notify --cli-binary-format raw-in-base64-out --payload '{}' out.json`. It fails reading `responsePayload`, and `simventory-notify-errors` fires within a few minutes.

<details>
<summary>Reference solution: metric filters</summary>

`filter-app-errors.json`:

```json
{
  "logGroupName": "/ecs/simventory",
  "filterName": "app-errors",
  "filterPattern": "{ $.level = \"error\" }",
  "metricTransformations": [
    { "metricName": "AppErrors", "metricNamespace": "Simventory", "metricValue": "1" }
  ]
}
```

`filter-failed-logins.json`:

```json
{
  "logGroupName": "/ecs/simventory",
  "filterName": "failed-logins",
  "filterPattern": "{ $.event = \"login_failed\" }",
  "metricTransformations": [
    { "metricName": "FailedLogins", "metricNamespace": "Simventory", "metricValue": "1" }
  ]
}
```

```powershell
aws logs put-metric-filter --cli-input-json file://filter-app-errors.json
aws logs put-metric-filter --cli-input-json file://filter-failed-logins.json
aws logs describe-metric-filters --log-group-name /ecs/simventory --query "metricFilters[].[filterName,filterPattern]" --output table
```
</details>

<details>
<summary>Reference solution: the four alarms</summary>

```powershell
$TOPIC = (aws sns list-topics --query "Topics[?ends_with(TopicArn, ':simventory-alerts')].TopicArn | [0]" --output text)

aws cloudwatch put-metric-alarm --alarm-name simventory-app-errors `
  --alarm-description "The app logged 10+ errors in 5 minutes. Logs Insights: filter level = 'error'" `
  --namespace Simventory --metric-name AppErrors --statistic Sum --period 300 --evaluation-periods 1 `
  --threshold 10 --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching `
  --alarm-actions $TOPIC --ok-actions $TOPIC

aws cloudwatch put-metric-alarm --alarm-name simventory-failed-logins `
  --alarm-description "20+ failed logins in 5 minutes: someone may be guessing passwords" `
  --namespace Simventory --metric-name FailedLogins --statistic Sum --period 300 --evaluation-periods 1 `
  --threshold 20 --comparison-operator GreaterThanOrEqualToThreshold --treat-missing-data notBreaching `
  --alarm-actions $TOPIC --ok-actions $TOPIC

foreach ($fn in "followup", "followup-notify") {
  $name = if ($fn -eq "followup") { "simventory-followup-errors" } else { "simventory-notify-errors" }
  aws cloudwatch put-metric-alarm --alarm-name $name `
    --alarm-description "The simventory-$fn Lambda function failed" `
    --namespace AWS/Lambda --metric-name Errors --dimensions "Name=FunctionName,Value=simventory-$fn" `
    --statistic Sum --period 300 --evaluation-periods 1 --threshold 1 --comparison-operator GreaterThanOrEqualToThreshold `
    --treat-missing-data notBreaching --alarm-actions $TOPIC --ok-actions $TOPIC
}
```
</details>

---

## Lesson 8: Harden the app

**Why:** Two easy openings remain in the app itself.

- **Unlimited login attempts.** Anyone can try passwords against `/login` as fast as they like. bcrypt slows each guess down, but a short or common password still falls quickly.
- **No security headers.** Browsers have protections that a site has to switch on with response headers, for example refusing to show your pages inside someone else's `<iframe>`, a trick ("clickjacking") that gets users to click buttons they can't see.

**Your task:**

1. **Security headers.** In `next.config.ts`, add a `headers()` function that sends these with every response (`source: "/:path*"`):

   | Header | Value | Effect |
   |---|---|---|
   | `X-Frame-Options` | `DENY` | no other site can frame your pages |
   | `X-Content-Type-Options` | `nosniff` | the browser trusts the declared file type instead of guessing |
   | `Referrer-Policy` | `strict-origin-when-cross-origin` | links to other sites don't reveal your page paths |
   | `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=()` | the pages can't ask for these at all |

   Also set **`poweredByHeader: false`**, so responses stop announcing `X-Powered-By: Next.js`.
2. **A login limit.** Write **`lib/rate-limit.ts`**, which counts failed logins per **IP + email** in memory:
   - after **5 failures within 15 minutes**, that IP + email is locked out until the 15 minutes are up
   - a successful login clears the count
   - the number of entries it keeps is capped, so someone trying thousands of different emails can't fill the container's memory

   Export `lockedOutMinutes(key)`, `recordFailure(key)` and `clearFailures(key)`.
3. Use it in **`login`** in `lib/actions/auth.ts`. Check the limit **before** looking up the user. When locked out, return *"Too many failed attempts. Try again in N minutes."* and log a `login_blocked` warning.

**Hints:**
- Next 16's `headers()` config is documented in `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/headers.md`.
- **Leave out `Strict-Transport-Security` (HSTS) for now.** It tells browsers "only ever use HTTPS for this site", and you don't have HTTPS yet. [Lesson 12](#lesson-12-stretch-https-with-your-own-domain) adds it.
- A `Content-Security-Policy` is the strongest header of all, but Next's inline scripts make it a project of its own (see `node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md`). The four above are safe to add without breaking anything.
- **Why IP + email, not just IP?** A restaurant's staff often share one internet connection. Locking out the whole IP after 5 typos would lock out everyone. Keying on both blocks guessing one account's password without punishing colleagues. (Someone spraying one common password across many accounts gets past it; that's what the `simventory-failed-logins` alarm is for.)
- A `Map` keeps entries in the order they were added, so `map.keys().next().value` is the oldest.
- **In memory means per container.** With one ECS task, every login goes through the same counter. With 3 tasks, an attacker gets up to 3 × 5 tries, and a deploy (a new container) resets everything. That's acceptable here. A shared store (the database, or a cache) would be the next step if you scale out.
- Pass `now` as an optional parameter (defaulting to `Date.now()`). Then you can test the window without waiting 15 minutes.
- Return the same *"Incorrect email or password."* whether the email exists or not, as `login` already does. A different message would tell an attacker which emails are real.

**Check it works:**
- With `npm run dev` running, `curl.exe -I http://localhost:3000/login` shows the four headers and **no** `X-Powered-By`. After you deploy, try it on the ALB address.
- Get the password wrong 5 times for one account. The 6th attempt, even with the **right** password, says *"Too many failed attempts. Try again in 15 minutes."* A **different** account still works from the same browser.
- Restart `npm run dev`, and the lockout is gone (it lived in memory).

<details>
<summary>Reference solution: the change to next.config.ts</summary>

Above `const nextConfig`:

```ts
// Sent with every response. HSTS is left out until the site has HTTPS
// (OPERATIONS.md, Lesson 12): over plain HTTP, browsers ignore it anyway.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
];
```

At the top of the `nextConfig` object:

```ts
  // Don't advertise the framework in an X-Powered-By header.
  poweredByHeader: false,

  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
```
</details>

<details>
<summary>Reference solution: lib/rate-limit.ts</summary>

```ts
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
```
</details>

<details>
<summary>Reference solution: lib/actions/auth.ts (with Lesson 4's logging)</summary>

```ts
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
```

`redirect()` works by throwing, so it must stay outside any `try/catch`, and the success log line comes before it.
</details>

---

## Lesson 9: Harden the AWS account

**Why:** The app is only as safe as the account it runs in. Most of these are one setting each, and all of them are free.

**Your task:** work through the checklist. Each row says what it protects against.

| # | Setting | Protects against | Where |
|---|---|---|---|
| 1 | **MFA on your IAM user** (the one in the `admin` group). The root user already has it. | A stolen password giving full control of the account | **IAM → Users → (you) → Security credentials → Assign MFA device**. An authenticator app is fine. |
| 2 | **ECR scan on push** | Shipping an image whose OS packages have known vulnerabilities | **ECR → Repositories → simventory → Edit → Scan on push** |
| 3 | **RDS deletion protection** | Deleting the database by mistake (it blocks the delete until you turn it off) | **RDS → simventory-db → Modify → Deletion protection** |
| 4 | **RDS backups for 7 days** instead of 1 | Noticing a bad change or a lost row too late to restore it | same page, **Backup retention period** |
| 5 | **ALB: drop invalid header fields** | Requests with malformed headers reaching the app (a request-smuggling trick) | **EC2 → Load balancers → simventory-alb → Attributes → Edit** |
| 6 | **S3 Block Public Access, account-wide** | Any bucket you create later being made public by accident | **S3 → Block Public Access settings for this account** |
| 7 | **Dependabot alerts** on GitHub | A dependency with a known vulnerability going unnoticed | **Repository → Settings → Advanced Security → Dependabot alerts → Enable** |

**Hints:**
- **Backups are free** up to the size of your database's storage (20 GB here), so 7 days costs nothing extra. Changing from 1 to 7 days causes no downtime; only switching backups off or on does.
- **Scan on push** only scans new pushes. The next pipeline deploy is scanned automatically. Basic scanning covers the image's OS (Alpine) packages. Your npm packages are what Dependabot and `npm audit` cover.
- `npm audit --omit=dev` checks only what goes into the production image. It reports **0** today. A plain `npm audit` reports a few moderate issues in **development** tools (an old `esbuild` used by `drizzle-kit`). They never reach production, so they aren't urgent.
- With MFA on, `aws login` in the CLI asks for a code as well. That's the point.
- **Skipped on purpose:**
  - **GuardDuty** (threat detection) isn't available on this account's plan.
  - A **CloudTrail trail** costs S3 storage. The free **Event history** already keeps 90 days of who changed what in the account: **CloudTrail → Event history**.
  - **AWS WAF** is about $6+ a month, a big share of a ~$35 bill. Lesson 8's login limit covers the main risk it would address.

**Check it works:**

```powershell
aws ecr describe-repositories --repository-names simventory --query "repositories[0].imageScanningConfiguration"   # scanOnPush: true
aws rds describe-db-instances --db-instance-identifier simventory-db --query "DBInstances[0].[DeletionProtection,BackupRetentionPeriod]"   # true, 7
aws iam list-mfa-devices --user-name <your-iam-user>   # one device
```

After the next deploy, look at the scan results: **ECR → simventory → (the newest image) → Vulnerabilities**. A few low or medium findings in Alpine packages are normal. A **critical** one is worth a look: often rebuilding picks up a fixed base image.

<details>
<summary>Reference solution: the same with the CLI (except MFA and Dependabot)</summary>

```powershell
$ACCOUNT = (aws sts get-caller-identity --query Account --output text)
$LB_ARN = (aws elbv2 describe-load-balancers --names simventory-alb --query "LoadBalancers[0].LoadBalancerArn" --output text)

aws ecr put-image-scanning-configuration --repository-name simventory --image-scanning-configuration scanOnPush=true
aws rds modify-db-instance --db-instance-identifier simventory-db --deletion-protection --backup-retention-period 7 --apply-immediately
aws elbv2 modify-load-balancer-attributes --load-balancer-arn $LB_ARN --attributes Key=routing.http.drop_invalid_header_fields.enabled,Value=true
aws s3control put-public-access-block --account-id $ACCOUNT --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

# Findings for the image that's live now
$IMAGE = (aws ecs describe-task-definition --task-definition simventory --query "taskDefinition.containerDefinitions[0].image" --output text)
aws ecr describe-image-scan-findings --repository-name simventory --image-id "imageTag=$($IMAGE.Split(':')[-1])" --query "imageScanFindings.findingSeverityCounts"
```

MFA has no sensible CLI path: it needs the QR code. Use the console.

**Tearing down later:** with deletion protection on, deleting `simventory-db` fails until you turn it off: `aws rds modify-db-instance --db-instance-identifier simventory-db --no-deletion-protection --apply-immediately`.
</details>

---

## Lesson 10: A budget that fits

**Why:** A budget is only useful if its alerts mean something. Right now:

- The **$10 monthly budget** will pass 85% and 100% in the first ten days of every month, because the app costs about **$35 a month**. An alert that always fires is an alert you learn to ignore.
- The **zero-spend budget** ($0.01) fired on day one and can't tell you anything more.
- **Credits** are paying the bill now, so nothing is charged to your card. But AWS Budgets counts **usage before credits**: the "monthly cost budget" shows the same $5.88 for 1–5 December as the gross usage. That's good, because it warns you about the real cost, which you'll pay once the credits run out.

What the money goes on (1–5 December, before credits):

| Service | 5 days | Per month (approx.) | What it is |
|---|---|---|---|
| Elastic Load Balancing | $1.89 | ~$11 | the ALB, charged per hour whether or not anyone visits |
| RDS | $1.58 | ~$10 | `db.t4g.micro` + 20 GB storage |
| VPC | $1.25 | ~$7.50 | public IPv4 addresses: the ALB's two and the task's one |
| ECS (Fargate) | $1.02 | ~$6 | 0.25 vCPU / 0.5 GB, around the clock |
| EC2 - Other, Secrets Manager, ECR, everything else | $0.14 | ~$1 | |
| **Total** | **$5.88** | **~$35** | |

**Your task:**

1. Find out how much credit you have left, and **when it expires**: **Billing and Cost Management → Credits**. Divide the remaining amount by ~$35. That's how many months the app runs for free.
2. Change **"monthly cost budget"** to a figure just above the real cost, so an alert means "something changed". The reference uses **$40**. Set its alerts to:
   - **actual** spend above **50%** (about mid-month: on track)
   - **actual** above **80%** (heads up)
   - **actual** above **100%** (over budget)
   - **forecasted** above **100%** (on course to go over)
3. Decide about the **zero-spend budget**. Delete it, or keep it, knowing it has already fired and stays fired.
4. Look at **Cost Anomaly Detection** (**Billing and Cost Management → Cost Anomaly Detection**). A monitor (`Default-Services-Monitor`) and a daily email subscription already exist. It learns your normal spend per service and emails you about unusual jumps, such as a NAT gateway left running. Leave it on.

**Hints:**
- **Budgets → monthly cost budget → Edit**: the amount is on the first page, the alerts on the second.
- **Why not keep $10 so it nags me?** Because then every month starts with alerts, and the one that matters (spend suddenly doubled) looks like the others. Set the budget to what you expect, and let the anomaly monitor catch surprises within the month.
- If credits run out or expire, the bill becomes real. That's the moment to do [Lesson 11](#lesson-11-stretch-pause-it-when-youre-not-using-it) or tear down (each guide has a tear-down section).
- Budgets update about three times a day, so a new alert doesn't fire the minute you cross a threshold.

**Check it works:** **Budgets** shows "monthly cost budget" with a **$40.00** limit and **4 alerts**. The overview shows what you've spent this month against it (around 15% early in the month, after a week).

<details>
<summary>Reference solution: the same with the CLI</summary>

```powershell
$ACCOUNT = (aws sts get-caller-identity --query Account --output text)
$EMAIL = "you@example.com"

# The amount
aws budgets update-budget --account-id $ACCOUNT --new-budget '{\"BudgetName\":\"monthly cost budget\",\"BudgetLimit\":{\"Amount\":\"40\",\"Unit\":\"USD\"},\"TimeUnit\":\"MONTHLY\",\"BudgetType\":\"COST\"}'

# The alerts: remove the old 85% one, then add 50% and 80% (100% actual and forecast already exist)
aws budgets delete-notification --account-id $ACCOUNT --budget-name "monthly cost budget" --notification NotificationType=ACTUAL,ComparisonOperator=GREATER_THAN,Threshold=85,ThresholdType=PERCENTAGE
foreach ($t in 50, 80) {
  aws budgets create-notification --account-id $ACCOUNT --budget-name "monthly cost budget" `
    --notification "NotificationType=ACTUAL,ComparisonOperator=GREATER_THAN,Threshold=$t,ThresholdType=PERCENTAGE" `
    --subscribers "SubscriptionType=EMAIL,Address=$EMAIL"
}

# Optional: the zero-spend budget
aws budgets delete-budget --account-id $ACCOUNT --budget-name "zero spend budget"

aws budgets describe-notifications-for-budget --account-id $ACCOUNT --budget-name "monthly cost budget" --output table
```

`update-budget` replaces the budget's settings with what you pass. If your budget had filters or cost-type options set, include them, or use the console.
</details>

---

## Lesson 11 (stretch): Pause it when you're not using it

**Why:** If the app is a course project that nobody uses on most days, about half of its cost can be switched off when you don't need it: the Fargate task, the RDS instance and the task's public IP address. The ALB and its two IP addresses keep charging, and so does RDS storage. Deleting the ALB is a tear-down, not a pause.

| | Per day | Paused? |
|---|---|---|
| Fargate task + its public IPv4 | ~$0.28 | ✅ stops |
| RDS instance (compute) | ~$0.28 | ✅ stops |
| RDS storage (20 GB) | ~$0.08 | ❌ keeps charging |
| ALB + its 2 public IPv4 addresses | ~$0.55 | ❌ keeps charging |
| **Saving** | **~$0.56 of ~$1.18** | |

**Your task:** write two scripts in the project root:

1. **`pause.ps1`**:
   - set the service's desired count to **0** and wait until no tasks are running
   - stop the RDS instance
   - disable the deploy workflow, so a push doesn't try to deploy to a paused app
2. **`resume.ps1`**:
   - start the RDS instance and wait until it's **available**
   - set the desired count back to **1** and wait until the service is stable
   - enable the workflow again
   - check `/api/health`

**Hints:**
- `aws ecs update-service --desired-count 0`, then `aws ecs wait services-stable`.
- `aws rds stop-db-instance` / `start-db-instance`, and `aws rds wait db-instance-available`. Starting takes 5–10 minutes.
- ⚠ **AWS starts a stopped RDS instance again by itself after 7 days**, so a long pause quietly ends. Run `pause.ps1` again if you're away longer. (There's no setting to change this.)
- `gh workflow disable deploy.yml` / `gh workflow enable deploy.yml`. While paused, a deploy would fail: the migrate task can't reach a stopped database, and the health check gets a 503.
- While paused, `simventory-alb-5xx` fires if anyone visits the app (the ALB answers 503). Expected.
- Copy the `Write-Step` and `$ErrorActionPreference = "Stop"` pattern from `deploy.ps1`, and check `$LASTEXITCODE` after each `aws` call.

**Check it works:** after `.\pause.ps1`, the service shows **0/0 tasks**, the database shows **Stopped**, and the Actions tab shows the workflow as disabled. After `.\resume.ps1`, the app works again with all its data.

<details>
<summary>Reference solution: pause.ps1 and resume.ps1</summary>

`pause.ps1`:

```powershell
<#
.SYNOPSIS
  Stop the parts of Simventory that are billed by the hour: the Fargate task and the RDS instance.
  The ALB keeps running (and billing). RDS starts again by itself after 7 days.
#>
param([string]$Region = "us-east-1")
$ErrorActionPreference = "Stop"
function Write-Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Assert-Exit($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)." } }

Write-Step "Disabling the deploy workflow"
gh workflow disable deploy.yml; Assert-Exit "gh workflow disable"

Write-Step "Scaling the service to 0 tasks"
aws ecs update-service --cluster simventory --service simventory-service --desired-count 0 --region $Region --query "service.desiredCount" | Out-Null
Assert-Exit "update-service"
aws ecs wait services-stable --cluster simventory --services simventory-service --region $Region; Assert-Exit "waiting for the service"

Write-Step "Stopping the database"
aws rds stop-db-instance --db-instance-identifier simventory-db --region $Region --query "DBInstance.DBInstanceStatus" --output text
Assert-Exit "stop-db-instance"

Write-Host "`nPaused. Resume with .\resume.ps1 (RDS restarts by itself after 7 days)." -ForegroundColor Green
```

`resume.ps1`:

```powershell
<#
.SYNOPSIS
  Start Simventory again after pause.ps1.
#>
param([string]$Region = "us-east-1")
$ErrorActionPreference = "Stop"
function Write-Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Assert-Exit($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)." } }

Write-Step "Starting the database (5-10 minutes)"
$status = aws rds describe-db-instances --db-instance-identifier simventory-db --region $Region --query "DBInstances[0].DBInstanceStatus" --output text
if ($status -eq "stopped") { aws rds start-db-instance --db-instance-identifier simventory-db --region $Region | Out-Null; Assert-Exit "start-db-instance" }
aws rds wait db-instance-available --db-instance-identifier simventory-db --region $Region; Assert-Exit "waiting for the database"

Write-Step "Scaling the service to 1 task"
aws ecs update-service --cluster simventory --service simventory-service --desired-count 1 --region $Region --query "service.desiredCount" | Out-Null
Assert-Exit "update-service"
aws ecs wait services-stable --cluster simventory --services simventory-service --region $Region; Assert-Exit "waiting for the service"

Write-Step "Enabling the deploy workflow"
gh workflow enable deploy.yml; Assert-Exit "gh workflow enable"

$dns = aws elbv2 describe-load-balancers --names simventory-alb --region $Region --query "LoadBalancers[0].DNSName" --output text
Write-Step "Checking http://$dns/api/health"
Invoke-WebRequest -Uri "http://$dns/api/health" -UseBasicParsing -TimeoutSec 15 | Select-Object -ExpandProperty Content
```

The pushes you made while paused weren't deployed. After resuming, use **Actions → Build, test and deploy → Run workflow** to deploy the latest `main`.
</details>

---

## Lesson 12 (stretch): HTTPS with your own domain

**Why:** This is the **biggest security gap left**. Over plain HTTP, everything between the browser and the ALB travels as readable text: the login form's password, and the session cookie that keeps you logged in. On public Wi-Fi, anyone on the same network can read both. HTTPS encrypts it. The certificate is free; what you need is a **domain name**, because certificates are issued for names, not for `simventory-alb-123.elb.amazonaws.com`.

**Cost:** a domain is a yearly fee, from a few dollars to about $15 depending on the ending (`.com` costs more than some newer endings). A Route 53 hosted zone is $0.50 a month. The ACM certificate is free.

**Your task:**

1. **Get a domain.** **Route 53 → Registered domains → Register domains**. Route 53 creates its hosted zone for you. (You can also use a domain you already own elsewhere; then create a hosted zone in Route 53 and point the domain's name servers at it.)
2. **Request a certificate.** **Certificate Manager (ACM) → Request → Public certificate** for `app.<your-domain>` (or the bare domain), **DNS validation**. Click **Create records in Route 53**, then wait until it says **Issued** (a few minutes).
3. **Point the name at the ALB.** In the hosted zone, **Create record**: `app`, type **A**, **Alias** → Application Load Balancer → your region → `simventory-alb`.
4. **Open port 443.** `simventory-alb-sg`: add an inbound rule **HTTPS, TCP 443, from `0.0.0.0/0`**.
5. **Add the HTTPS listener.** **EC2 → Load balancers → simventory-alb → Listeners → Add listener**: HTTPS 443, forward to `simventory-tg`, your ACM certificate, security policy `ELBSecurityPolicy-TLS13-1-2-2021-06`.
6. **Send HTTP to HTTPS.** Edit the **HTTP:80** listener's default action to **Redirect to URL**: HTTPS, port 443, status **301**.
7. **Make the cookie HTTPS-only.** **ECS → Task definitions → simventory → Create new revision**: set the environment variable `COOKIE_SECURE` to `true`. Then **update the service** to that revision. (The pipeline copies the newest revision's settings into every deploy, so the change carries forward.)
8. **Add HSTS.** In `next.config.ts`, add `{ key: "Strict-Transport-Security", value: "max-age=31536000" }` to the security headers, then push.
9. **Update the URLs:** the GitHub variable `APP_URL` (`gh variable set APP_URL --body https://app.<your-domain>`) and the `APP_URL` environment variable of `simventory-followup-notify`, so the email links use HTTPS.

**Hints:**
- **The certificate must be in the same region as the ALB.**
- **Do step 7 last**, after HTTPS works. With `COOKIE_SECURE=true` over plain HTTP, the browser drops the cookie and you can't log in at all.
- Start HSTS with a **short** `max-age` (e.g. `300`, 5 minutes) while testing, and raise it to a year once everything works. Browsers remember HSTS for the whole `max-age`, so a mistake with a long one is hard to undo.
- The smoke test in the pipeline keeps `COOKIE_SECURE=false`: it runs over plain HTTP on the runner, which is correct.
- `deploy.ps1`'s health check uses `http://`. It still works, because the redirect is followed, but you may want to switch it to the new name.

**Check it works:**
- `https://app.<your-domain>` shows a padlock, and logging in works.
- `http://app.<your-domain>` and the old `http://<alb-dns-name>` both redirect to HTTPS.
- `curl.exe -sI https://app.<your-domain>/login` shows `Strict-Transport-Security`.
- In the browser's dev tools (**Application → Cookies**), `simventory_session` has **Secure** ticked.

---

## Lesson 13: Costs, cleanup and troubleshooting

### Rough costs

Check the current AWS pricing pages.

| Resource | Approx. |
|---|---|
| CloudWatch alarms: 8 alarm metrics (the rate alarm counts as 2) | free: 10 are included each month, then $0.10 each a month |
| Custom metrics from the 2 metric filters | free: 10 are included, then $0.30 each a month |
| Log ingestion and storage | free up to 5 GB a month; Simventory writes far less |
| Logs Insights queries | $0.005 per GB scanned: fractions of a cent here |
| SNS email | first 1,000 a month free |
| Budgets and Cost Anomaly Detection | free (only budgets with automated *actions* are charged, after the first two) |
| ECR basic scanning, RDS backups within 20 GB, MFA, Block Public Access, Dependabot | free |
| *Optional:* a domain + hosted zone ([Lesson 12](#lesson-12-stretch-https-with-your-own-domain)) | yearly domain fee + $0.50 / month |
| *Not used:* WAF, GuardDuty, a CloudTrail trail, ALB access logs | *see [Lesson 9](#lesson-9-harden-the-aws-account)* |

### Tear down

The code changes from Lessons 3, 4 and 8 cost nothing and can stay. To remove the AWS side:

1. **CloudWatch → Alarms:** delete the 7 `simventory-*` alarms.
2. **CloudWatch → Log groups → `/ecs/simventory` → Metric filters:** delete `app-errors` and `failed-logins`.
3. **CloudWatch → Logs Insights → Saved queries:** delete the two queries.
4. **SNS:** delete the topic `simventory-alerts`.
5. **RDS:** turn deletion protection off before tearing down the database ([Lesson 9](#lesson-9-harden-the-aws-account)).
6. **Keep the budget and Cost Anomaly Detection** until the account is closed. They're free, and they're how you'd notice something you forgot to delete.

If you're also tearing down the app ([CONTAINERIZE.md](CONTAINERIZE.md#tear-down-after-grading-in-this-order)), do steps 1–4 first, or the alarms fire as the app disappears.

```powershell
aws cloudwatch delete-alarms --alarm-names simventory-5xx-rate simventory-alb-5xx simventory-unhealthy simventory-app-errors simventory-failed-logins simventory-followup-errors simventory-notify-errors
aws logs delete-metric-filter --log-group-name /ecs/simventory --filter-name app-errors
aws logs delete-metric-filter --log-group-name /ecs/simventory --filter-name failed-logins
aws sns delete-topic --topic-arn (aws sns list-topics --query "Topics[?ends_with(TopicArn, ':simventory-alerts')].TopicArn | [0]" --output text)
```

### Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| No alarm emails at all | The subscription is still **Pending confirmation**, or the email went to spam | Confirm it ([Lesson 5](#lesson-5-an-alerts-topic)). `aws sns list-subscriptions-by-topic` shows the status. |
| An alarm stays in **Insufficient data** | No datapoints yet (no traffic, no matching log lines), or wrong dimensions | Normal at first. If it never changes, check the dimension values: the **end** of the ARN, e.g. `app/simventory-alb/<id>`, not the name ([Lesson 6](#lesson-6-alarm-on-a-high-error-rate)). |
| The rate alarm never fires, even with errors | Fewer than 20 requests in the period, or the errors are on streamed pages (HTTP 200) | Expected at low traffic, and for streamed pages. `simventory-app-errors` catches those ([Lesson 7](#lesson-7-alarm-on-app-and-function-errors)). |
| A metric such as `HTTPCode_Target_5XX_Count` isn't in the console's **Select metric** list | The console only lists metrics with data in the last two weeks, and there have been no 5xx responses | Add it by hand in the **Source** tab, or use the CLI ([Lesson 6](#lesson-6-alarm-on-a-high-error-rate)) |
| The rate alarm's graph is empty | `FILL(errors, 0)` is missing: no 5xx means no datapoints, and the formula has nothing to compute | Use the expression from the reference |
| A metric filter never counts anything | The lines aren't JSON (the code isn't deployed yet), or the pattern's quotes were lost | Test with `aws logs test-metric-filter`. Create the filter from a JSON file, not PowerShell arguments. |
| `put-metric-filter` says `Invalid character(s) in term` | PowerShell 5.1 dropped the `"` inside the pattern | Use `--cli-input-json file://...` ([Lesson 7](#lesson-7-alarm-on-app-and-function-errors)) |
| One broken page logs 3 identical error lines | Next reports the error once per `<Suspense>` boundary that hit it; they share a `digest` | Expected. Group by `digest` in Logs Insights. |
| Error lines contain `params:` with emails or hashes | `errorFields` doesn't cut the message | Split at `"\nparams:"` ([Lesson 3](#lesson-3-structured-logs-from-the-app)) |
| `ip` is always `unknown` in production | Reading the wrong header, or locally there's no ALB | It's `x-forwarded-for`, last entry. Locally `unknown` is expected. |
| Every failed login shows the same IP | Taking the **first** entry of `x-forwarded-for` from behind a proxy, or several users share one connection | Take the **last** entry. Shared restaurant Wi-Fi really does share one IP; that's why the limit is per IP + email. |
| The login lockout disappears after a deploy | The counts live in the container's memory | Expected ([Lesson 8](#lesson-8-harden-the-app)) |
| Security headers missing | The code isn't deployed yet, or you're looking at a cached response | `curl.exe -I` on the ALB address after the deploy finishes. They're on `/_next/static/...` files too. |
| `X-Powered-By` still present | `poweredByHeader: false` is missing or in the wrong object | It goes at the top level of `nextConfig` |
| Budget alert says you're over budget, but you paid nothing | Credits cover the bill; the budget counts usage before credits | Working as intended: it shows the real cost ([Lesson 10](#lesson-10-a-budget-that-fits)) |
| The database is running again although you paused it | AWS restarts a stopped RDS instance after 7 days | Run `pause.ps1` again ([Lesson 11](#lesson-11-stretch-pause-it-when-youre-not-using-it)) |
| Can't log in after switching on HTTPS | `COOKIE_SECURE=true` but you're on `http://`, or HSTS isn't there yet | Use the `https://` address. Do step 7 of [Lesson 12](#lesson-12-stretch-https-with-your-own-domain) only after HTTPS works. |
| ACM certificate stuck on **Pending validation** | The validation CNAME isn't in the hosted zone, or the domain's name servers don't point at Route 53 | Click **Create records in Route 53** on the certificate. For an outside domain, set its name servers to the hosted zone's four `NS` values. |
| Deleting `simventory-db` fails: "deletion protection is enabled" | [Lesson 9](#lesson-9-harden-the-aws-account) | `aws rds modify-db-instance --db-instance-identifier simventory-db --no-deletion-protection --apply-immediately` |

**Where to look first:** the alarm email names the alarm. Open it in **CloudWatch → Alarms** to see the graph, then run the **Errors, newest first** query in Logs Insights for the same time range. For deploys, check the pipeline's run summary and **ECS → simventory-service → Events**.
