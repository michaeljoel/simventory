# Adding a serverless order follow-up reminder to Simventory

This guide teaches you to build an **AWS Lambda** function that runs every weekday morning on a schedule. It finds purchase orders that were **sent to a supplier 3 or more days ago but still haven't been received**, and emails the managers a list with each supplier's phone number and email address, so they know who to chase. You write the code and run the commands yourself. Each lesson has:

- **Why**: the idea behind the step
- **Your task**: what to build or run
- **Hints**: nudges, not answers
- **Check it works**: how you know you're done
- **Reference solution**: collapsed. Try first, then peek if you're stuck.

When you're finished, a late delivery can't slip through unnoticed. Every morning it's in someone's inbox until the order is received or cancelled.

```
                              AWS (your account)
   EventBridge Scheduler ──"8:00, Mon–Fri"──▶ Lambda: simventory-followup
                                                 │  (inside your VPC, no internet access)
                                                 ▼  port 5432
                                              Amazon RDS (the same database the app uses)

   Lambda service ──on success / on failure──▶ SNS topic ──email──▶ managers
```

**Commands are shown for PowerShell on Windows.** Where Git Bash or macOS/Linux differ, there's a note.

---

## Contents

- [Before you start](#before-you-start)
- [Lesson 1: Serverless in 10 minutes](#lesson-1-serverless-in-10-minutes)
- [Lesson 2: Decide exactly what the job does](#lesson-2-decide-exactly-what-the-job-does)
- [Lesson 3: Write the handler](#lesson-3-write-the-handler)
- [Lesson 4: Run it locally](#lesson-4-run-it-locally)
- [Lesson 5: Bundle it for Lambda](#lesson-5-bundle-it-for-lambda)
- [Lesson 6: Networking: a function with no internet](#lesson-6-networking-a-function-with-no-internet)
- [Lesson 7: The execution role](#lesson-7-the-execution-role)
- [Lesson 8: Create the function](#lesson-8-create-the-function)
- [Lesson 9: Email the result with SNS and destinations](#lesson-9-email-the-result-with-sns-and-destinations)
- [Lesson 10: Schedule it with EventBridge Scheduler](#lesson-10-schedule-it-with-eventbridge-scheduler)
- [Lesson 11: Ship updates with a script](#lesson-11-ship-updates-with-a-script)
- [Lesson 12 (stretch): A readable email, and none on quiet days](#lesson-12-stretch-a-readable-email-and-none-on-quiet-days)
- [Lesson 13: Costs, cleanup and troubleshooting](#lesson-13-costs-cleanup-and-troubleshooting)

---

## Before you start

You need the AWS side of [CONTAINERIZE.md](CONTAINERIZE.md) in place, at least through **Lesson 11**:

- the RDS database `simventory-db`, migrated and seeded
- the security groups `simventory-app-sg` and `simventory-db-sg`
- the secret `simventory/app` (you'll copy `DATABASE_URL` out of it)

And locally:

- the database container running (`docker compose up -d db`), with the migrations and seed loaded
- AWS CLI v2 logged in to the **same region** as everything else

Check:

```powershell
docker compose ps                  # db is "healthy"
aws sts get-caller-identity        # prints your account number
aws rds describe-db-instances --db-instance-identifier simventory-db --query "DBInstances[0].DBInstanceStatus" --output text   # available
```

> **Cost.** Everything in this guide is effectively free: a function that runs for a second or two once a day, a schedule and a few emails. [Lesson 6](#lesson-6-networking-a-function-with-no-internet) explains the design choice that keeps it free (no NAT gateway). The RDS database you already have is still the main cost.

---

## Lesson 1: Serverless in 10 minutes

**Why:** Your app runs on Fargate **all the time**, waiting for requests. A daily reminder only needs to run for a second or two. With **Lambda** you upload a function, AWS runs it when something triggers it, and you pay only for the milliseconds it runs. There's no server to keep running and nothing to scale.

Key words:

| Term | Meaning | Simventory example |
|---|---|---|
| **Function** | Your code plus its settings (runtime, memory, timeout, env vars) | `simventory-followup` |
| **Handler** | The exported function Lambda calls, written `file.export` | `index.handler` → `export async function handler()` in `index.js` |
| **Event** | The JSON input for one run | `{}`: the schedule has nothing to tell it |
| **Invocation** | One run. **Synchronous**: the caller waits for the answer. **Asynchronous**: Lambda queues the event, replies "202 Accepted" at once, and runs it soon after. | The console's Test button is synchronous. The schedule is asynchronous. |
| **Cold start** | The first run on a fresh instance loads your code first, which adds a few hundred ms | Every run, since it only runs once a day. That doesn't matter here. |
| **Execution role** | The IAM role the function runs as: what it is allowed to do in AWS | Create network interfaces in your VPC, write logs, publish to SNS |
| **Timeout** | Lambda kills the run after this long. The default is **3 seconds**. | Raise it to 30 |
| **Destination** | Where Lambda sends the result of an *asynchronous* run, on success or on failure | An SNS topic that emails the managers |
| **Schedule** | A rule that invokes a target at set times | Weekdays at 8:00 in your time zone |

**How this differs from your container:**

| | ECS Fargate (the app) | Lambda (the job) |
|---|---|---|
| Runs | All the time | Only when invoked, up to 15 minutes per run |
| Package | Docker image in ECR | A `.zip` of bundled JavaScript |
| Entry point | `node server.js` listening on a port | One exported function, no port |
| Config | Task definition | Function configuration |
| Pays for | Every hour it's up | Each run, by the millisecond |

**Your task:** read the "How it works" panel on the Lambda console's start page.

---

## Lesson 2: Decide exactly what the job does

**Why:** A scheduled job runs while nobody is watching, and AWS can run it **more than once**: failed async invocations are retried, and both Lambda and EventBridge Scheduler promise delivery "at least once", not "exactly once". So decide the rules first, including what happens if it runs twice.

This job is the easy kind: it **only reads**. If it runs twice, the worst that happens is a duplicate email. Nothing in the database can end up wrong. Keep it that way: a job that never writes is a job you never have to clean up after.

**The rules** (this is your spec):

1. **Which orders:** status `ordered` (sent to the supplier) and `orderedAt` at least **N days** ago. Drafts haven't been sent yet. Received and cancelled orders are finished.
2. **N comes from an env var**, `OVERDUE_DAYS`, defaulting to **3**. A whole number, 0 or more. Throw a clear error otherwise. (`0` means "every sent order", which is handy for testing.)
3. **For each order, report:** its ID, the supplier's name, contact name, phone and email, when it was sent, how many whole days it has been waiting, the number of lines and the order total.
4. **Longest wait first.**
5. **Remind every day** until the order is received or cancelled. No "already reminded" flag: that would mean writing to the database, and this job never writes.
6. **Report back:** return `{ overdueDays, overdue: [...] }`. That object becomes the email in Lesson 9.

**Why not reuse `lib/queries.ts`?** Three reasons:
- it imports `server-only`, which throws outside a Next.js server
- every query calls `getCurrentUser()`, which needs a logged-in session cookie, and a schedule has no session
- `db/index.ts` opens a pool of up to 10 connections, and a once-a-day job needs one

So the function imports only **`db/schema.ts`**: the table definitions, which depend on nothing but `drizzle-orm`. It sets up its own single connection. You *can* copy ideas from `lib/queries.ts`, though: `getPurchaseOrders` already works out each order's line count and total.

**Check it works:** you can say why running this job twice is harmless, and why a reorder job that *creates* orders would need much more care.

---

## Lesson 3: Write the handler

**Why:** This is the actual logic: one Drizzle query, exactly like the rest of the app. Lambda is just how it gets run.

**Your task:** create **`functions/followup/index.ts`**, exporting:

```ts
export async function handler(): Promise<FollowUpResult>
```

where:

```ts
type OverdueOrder = {
  purchaseOrderId: number;
  supplier: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  orderedAt: string;    // ISO date-time
  daysWaiting: number;
  lines: number;
  total: number;
};

type FollowUpResult = { overdueDays: number; overdue: OverdueOrder[] };
```

Steps inside the handler:

1. Read `DATABASE_URL` (throw if it's missing) and `OVERDUE_DAYS` (validate it).
2. Create a `postgres(...)` client with **`max: 1`** and wrap it with `drizzle({ client, schema })`.
3. Work out the **cutoff**: now minus N days.
4. Select from `purchaseOrders` joined to `suppliers`, where the status is `ordered` and `orderedAt` ≤ cutoff, ordered by `orderedAt`.
5. Map each row to an `OverdueOrder`, working out `daysWaiting`.
6. `console.log` the result as JSON (it shows up in CloudWatch Logs), then return it.
7. In a `finally`, call `client.end()`, so an open socket doesn't keep the run alive until the timeout.

**Hints:**
- Import with relative paths: `import * as schema from "../../db/schema"`.
- `lte(purchaseOrders.orderedAt, cutoff)` works with a JavaScript `Date`.
- For `lines` and `total`, copy the two `sql<number>\`(select ...)\`.mapWith(Number)` subqueries from `getPurchaseOrders` in [lib/queries.ts](lib/queries.ts). `mapWith(Number)` matters because Postgres returns `count` and `numeric` as strings.
- `orderedAt` comes back as a `Date | null`. Your `where` guarantees it isn't null, but TypeScript can't know that, so handle the `null` case somehow.
- Whole days waiting: `Math.floor((Date.now() - orderedAt.getTime()) / 86_400_000)`.
- Don't install `@types/aws-lambda`. This handler ignores its event, so it needs no Lambda types.
- `next build` type-checks every `.ts` file in the project, including `functions/`, because `tsconfig.json` includes `**/*.ts`. Run `npm run typecheck` before moving on.

**Check it works:** `npm run typecheck` and `npm run lint` both pass.

<details>
<summary>Reference solution: functions/followup/index.ts</summary>

```ts
import { and, asc, eq, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../../db/schema";

const { purchaseOrders, purchaseOrderLines, suppliers } = schema;

export type OverdueOrder = {
  purchaseOrderId: number;
  supplier: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  orderedAt: string; // ISO date-time
  daysWaiting: number;
  lines: number;
  total: number;
};

export type FollowUpResult = {
  overdueDays: number;
  overdue: OverdueOrder[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

export async function handler(): Promise<FollowUpResult> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");

  const overdueDays = Number(process.env.OVERDUE_DAYS ?? 3);
  if (!Number.isInteger(overdueDays) || overdueDays < 0) {
    throw new Error("OVERDUE_DAYS must be a whole number, 0 or more.");
  }

  // One connection, opened and closed per run: the job runs once a day.
  const client = postgres(url, { max: 1, connect_timeout: 10 });
  const db = drizzle({ client, schema });

  try {
    const now = Date.now();
    const cutoff = new Date(now - overdueDays * DAY_MS);

    // Sent to the supplier on or before the cutoff, and still not received.
    // The two subqueries are the same ones getPurchaseOrders uses in lib/queries.ts.
    const rows = await db
      .select({
        id: purchaseOrders.id,
        orderedAt: purchaseOrders.orderedAt,
        supplier: suppliers.name,
        contactName: suppliers.contactName,
        phone: suppliers.phone,
        email: suppliers.email,
        lines:
          sql<number>`(select count(*) from ${purchaseOrderLines} where ${purchaseOrderLines.purchaseOrderId} = ${purchaseOrders.id})`.mapWith(
            Number,
          ),
        total:
          sql<number>`(select coalesce(sum(${purchaseOrderLines.quantity} * ${purchaseOrderLines.unitCost}), 0) from ${purchaseOrderLines} where ${purchaseOrderLines.purchaseOrderId} = ${purchaseOrders.id})`.mapWith(
            Number,
          ),
      })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(purchaseOrders.supplierId, suppliers.id))
      .where(
        and(
          eq(purchaseOrders.status, "ordered"),
          lte(purchaseOrders.orderedAt, cutoff),
        ),
      )
      .orderBy(asc(purchaseOrders.orderedAt)); // longest wait first

    const overdue = rows.map((r) => {
      // The where clause guarantees orderedAt is set; TypeScript can't know that.
      const orderedAt = r.orderedAt ?? new Date(now);
      return {
        purchaseOrderId: r.id,
        supplier: r.supplier,
        contactName: r.contactName,
        phone: r.phone,
        email: r.email,
        orderedAt: orderedAt.toISOString(),
        daysWaiting: Math.floor((now - orderedAt.getTime()) / DAY_MS),
        lines: r.lines,
        total: r.total,
      };
    });

    const result = { overdueDays, overdue };
    console.log(JSON.stringify(result));
    return result;
  } finally {
    await client.end();
  }
}
```
</details>

---

## Lesson 4: Run it locally

**Why:** A Lambda handler is just an async function. You can call it from a tiny script against your Docker database, and find bugs in seconds instead of after a deploy.

**Your task:**

1. Create **`functions/followup/run-local.ts`**: import `handler`, call it, print the result, and set `process.exitCode = 1` if it throws.
2. Add an npm script to `package.json`:
   ```json
   "followup:local": "node --env-file-if-exists=.env --import tsx functions/followup/run-local.ts"
   ```
   (`tsx` is already a dev dependency. `--import tsx` lets Node run TypeScript directly.)
3. Run it: `npm run followup:local`. The demo seed has no sent orders, so you'll get `"overdue": []`. That's correct, but it doesn't prove much.
4. **Make an order overdue.** In the app at <http://localhost:3000>, create two purchase orders and click **Mark as sent** on both. They're sent *now*, so they aren't overdue yet. Backdate one of them in the database:
   ```powershell
   docker compose exec db psql -U simventory -c "update purchase_orders set ordered_at = now() - interval '5 days' where id = <ID>;"
   ```
   Use the order number shown in the app (PO #…) as `<ID>`.
5. Run it again, then with `OVERDUE_DAYS=0`:
   ```powershell
   npm run followup:local
   $env:OVERDUE_DAYS = "0"; npm run followup:local
   Remove-Item Env:OVERDUE_DAYS
   ```

> `$env:OVERDUE_DAYS = ...` stays set for the rest of that PowerShell window until you remove it. (Git Bash: `OVERDUE_DAYS=0 npm run followup:local` sets it for that one command only.)

**Check it works:**
- **Default (3 days):** only the backdated order, with `"daysWaiting": 5`, the supplier's phone and email, and a `total` that matches the order page in the app.
- **`OVERDUE_DAYS=0`:** both sent orders, the backdated one first.
- Open the backdated order in the app, click **Receive delivery**, and run again: it's gone from the list.
- `$env:OVERDUE_DAYS = "abc"` → a clear error, not a crash halfway through.

<details>
<summary>Reference solution: functions/followup/run-local.ts</summary>

```ts
import { handler } from "./index";

handler()
  .then((result) => console.log(JSON.stringify(result, null, 2)))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
```
</details>

---

## Lesson 5: Bundle it for Lambda

**Why:** Lambda's Node.js runtime runs **JavaScript**, not TypeScript, and it only has what's in your zip. Lambda doesn't run `npm install`. A **bundler** follows your imports from `index.ts` and writes **one file** containing only the code you use: your handler, the schema, the parts of Drizzle you call, and `postgres`. It's the same idea as Next's `standalone` output in the Docker guide.

**Your task:**

1. Install **esbuild** as a dev dependency: `npm install -D esbuild`.
2. Add a build script:
   ```json
   "build:followup": "esbuild functions/followup/index.ts --bundle --platform=node --target=node22 --format=cjs --outfile=dist/followup/index.js"
   ```
3. Build it and zip the result:
   ```powershell
   npm run build:followup
   Compress-Archive -Path dist\followup\index.js -DestinationPath dist\followup.zip -Force
   ```
4. Add `/dist` to `.gitignore`, and `dist` to `.dockerignore`. (Biome already ignores `dist`.)

**Hints:**
- `--platform=node` keeps Node's built-ins (`net`, `tls`, `crypto`) as imports instead of trying to bundle them.
- `--format=cjs` writes CommonJS. ESM can fail at runtime with `Dynamic require of "x" is not supported` when it contains bundled CommonJS packages.
- The zip must have `index.js` at its **root**, not inside a folder. The handler setting `index.handler` means "the `handler` export of `index.js` at the top of the zip".
- Test the **bundle**, not just the source. This proves nothing is missing from it:
  ```powershell
  node --env-file=.env -e "require('./dist/followup/index.js').handler()"
  ```

**Check it works:** `dist/followup/index.js` is about **400 KB**, the command above prints the same result as Lesson 4, and `tar -tf dist\followup.zip` lists exactly one file.

---

## Lesson 6: Networking: a function with no internet

**Why:** Your RDS database has **Public access: No**. Only things inside your VPC, with the right security group, can reach it. By default a Lambda function runs *outside* your VPC, so it can reach the internet but **not** your database. Attach it to the VPC and it can reach the database, but it now has **no internet at all**: Lambda never gives functions in a VPC a public IP, even in public subnets. (That's the opposite of Fargate, where "Public IP: on" fixed it.)

The usual fixes for "VPC *and* internet" cost money:

| Option | Gives the function | Approx. cost |
|---|---|---|
| NAT gateway | the whole internet | ~$32+/month plus data |
| VPC interface endpoints | specific AWS services (Secrets Manager, SNS…) | ~$7/month **per service, per AZ** |
| **Design it so the function doesn't need the internet** | only the database | **$0** |

This guide uses the third option:
- **The database URL comes from an encrypted environment variable** instead of being fetched from Secrets Manager at run time. (Lambda encrypts env vars at rest. Anyone with permission to view the function's configuration can read them.)
- **The email is sent by the Lambda service, not by your code.** A *destination* (Lesson 9) is delivered by Lambda itself after your function returns, from outside your VPC. Your code just returns the result.

So the function needs exactly one network path: **to RDS on port 5432**.

```
[Lambda: simventory-fn-sg] ──5432──▶ [RDS: simventory-db-sg]
```

**Your task:** in **EC2 → Security Groups**, in the default VPC:

1. Create **`simventory-fn-sg`** with **no inbound rules** (nothing calls into a Lambda function over the network) and the default outbound rule.
2. Edit **`simventory-db-sg`** → inbound rules → **add** a rule: PostgreSQL, TCP **5432**, source **`simventory-fn-sg`**. Keep the existing rule for `simventory-app-sg`.

**Hints:**
- If you used the tighter outbound rules from the Docker guide, give `simventory-fn-sg` a single outbound rule too: TCP 5432 to `simventory-db-sg`.
- Write down the ID of `simventory-fn-sg` and of two default-VPC subnets in **different** Availability Zones. You'll need them in Lesson 8.

**Check it works:** `simventory-db-sg` now has **two** inbound rules, one from the app's group and one from the function's group.

---

## Lesson 7: The execution role

**Why:** The function needs permission to (a) create network interfaces in your VPC, (b) write its logs to CloudWatch, and (c) publish its result to SNS (added in Lesson 9). That comes from its **execution role**, just as `ecsTaskExecutionRole` let ECS pull images and read secrets.

**Your task:** **IAM → Roles → Create role**:

| Setting | Value |
|---|---|
| Trusted entity | AWS service → **Lambda** |
| Permissions | the AWS managed policy **`AWSLambdaVPCAccessExecutionRole`** |
| Role name | `simventory-followup-role` |

That managed policy covers (a) and (b). You'll add (c) in Lesson 9, once the topic exists.

**Hints:**
- `AWSLambdaBasicExecutionRole` (logs only) is **not** enough. Without the VPC permissions, creating the function fails with "The provided execution role does not have permissions to call CreateNetworkInterface on EC2".

**Check it works:** the role shows one attached policy, and its **Trust relationships** tab names `lambda.amazonaws.com`.

<details>
<summary>Reference solution: the same with the CLI</summary>

Save as `trust-lambda.json`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Principal": { "Service": "lambda.amazonaws.com" }, "Action": "sts:AssumeRole" }
  ]
}
```

```powershell
aws iam create-role --role-name simventory-followup-role --assume-role-policy-document file://trust-lambda.json
aws iam attach-role-policy --role-name simventory-followup-role --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole
```
</details>

---

## Lesson 8: Create the function

**Your task:** **Lambda → Create function → Author from scratch**:

| Setting | Value | Why |
|---|---|---|
| Function name | `simventory-followup` | |
| Runtime | **Node.js 22.x** | matches `engines` in `package.json` and your Docker image |
| Architecture | **arm64** | about 20% cheaper. Your bundle is plain JavaScript, so unlike the Docker image there's no x86/arm mismatch to worry about. |
| Execution role | Use an existing role → **`simventory-followup-role`** | Lesson 7 |
| Advanced settings → **Enable VPC** | default VPC; **two subnets** in different AZs; security group **`simventory-fn-sg`** only | Lesson 6 |

Creating it takes a minute or two (the **State** shows *Pending* while Lambda sets up its network interfaces). Then:

1. **Code → Upload from → .zip file** → `dist/followup.zip`. Under **Runtime settings** the handler should read `index.handler`.
2. **Configuration → General configuration → Edit:** memory **256 MB**, timeout **30 seconds**.
3. **Configuration → Environment variables → Edit:**
   - `DATABASE_URL`: copy it from **Secrets Manager → `simventory/app` → Retrieve secret value**. It must end in `?sslmode=require`.
   - `OVERDUE_DAYS` = `3`

**Test it:** **Test** tab → new event, name `empty`, JSON `{}` → **Test**.

**Check it works:**
- The result is green and shows `{"overdueDays":3,"overdue":[...]}`. Your live app probably has no overdue orders, so `[]` is likely.
- Set `OVERDUE_DAYS` = `0` and test again: every sent order on the live app appears. (If there are none, mark a draft as sent in the live app first.) Then put it back to `3`.
- The log output ends with `REPORT ... Duration: ... ms`.

> **If you rotate the RDS password later**, update it in two places: the `simventory/app` secret (for the app) and this env var.

<details>
<summary>Reference solution: the same with the CLI</summary>

Save the environment as `followup-env.json`. A JSON file avoids PowerShell quoting trouble with the `?` and `=` in the URL:

```json
{ "Variables": { "DATABASE_URL": "postgres://simventory:<password>@<endpoint>:5432/simventory?sslmode=require", "OVERDUE_DAYS": "3" } }
```

```powershell
$REGION  = "us-east-1"
$ACCOUNT = (aws sts get-caller-identity --query Account --output text)

aws lambda create-function --function-name simventory-followup --runtime nodejs22.x --architectures arm64 --handler index.handler --role "arn:aws:iam::${ACCOUNT}:role/simventory-followup-role" --zip-file fileb://dist/followup.zip --timeout 30 --memory-size 256 --vpc-config "SubnetIds=subnet-aaa,subnet-bbb,SecurityGroupIds=sg-fnxxxx" --environment file://followup-env.json --region $REGION

aws lambda wait function-active-v2 --function-name simventory-followup --region $REGION

# A synchronous test run; the result is written to out.json
aws lambda invoke --function-name simventory-followup --region $REGION out.json; Get-Content out.json
aws logs tail /aws/lambda/simventory-followup --since 10m --region $REGION
```

**Don't commit `followup-env.json`**: it contains the database password. Delete it once the function exists.
</details>

---

## Lesson 9: Email the result with SNS and destinations

**Why:** The whole point is an email. **Amazon SNS** (Simple Notification Service) is a "topic" that people subscribe to, by email in this case. A Lambda **destination** sends each asynchronous run's result to the topic, and Lambda delivers it itself, so your code (which has no internet) never has to. A second destination emails you if the job **fails**, so a broken reminder doesn't fail silently.

> ⚠ **Destinations only fire for asynchronous invocations.** The console's **Test** button is *synchronous*, so it never sends an email. The schedule is asynchronous. To test by hand, use `--invocation-type Event` (below).

**Your task:**

1. **SNS → Topics → Create topic**: type **Standard**, name `simventory-followup`. Copy its **ARN**.
2. **Create subscription**: protocol **Email**, endpoint = a manager's address. Open that inbox and click **Confirm subscription**. Until it's confirmed, nothing is delivered. Repeat for each person.
3. Let the function publish to the topic. **IAM → Roles → `simventory-followup-role` → Add permissions → Create inline policy → JSON:**
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       { "Effect": "Allow", "Action": "sns:Publish", "Resource": "arn:aws:sns:<region>:<account>:simventory-followup" }
     ]
   }
   ```
4. **Lambda → `simventory-followup` → Configuration → Destinations → Add destination**, twice:
   - Source **Asynchronous invocation**, condition **On success**, type **SNS topic** → `simventory-followup`
   - Source **Asynchronous invocation**, condition **On failure**, type **SNS topic** → `simventory-followup`
5. **Configuration → Asynchronous invocation → Edit:** retry attempts **2**, maximum age of event **1 hour**. Retries are safe because the job only reads.

**Test it asynchronously:**

```powershell
aws lambda invoke --function-name simventory-followup --invocation-type Event --region us-east-1 "$env:TEMP\out.json"
```

It returns `"StatusCode": 202` straight away. That means "queued", not "done".

**Check it works:**
- Within a minute an email arrives, titled "AWS Notification Message". The body is JSON: find `"condition":"Success"` and your result under `"responsePayload"`. It's not pretty, and it arrives even when the list is empty. [Lesson 12](#lesson-12-stretch-a-readable-email-and-none-on-quiet-days) fixes both.
- **Break it on purpose:** set `OVERDUE_DAYS` to `abc` and invoke asynchronously again. Lambda tries 3 times (1 + 2 retries, a few minutes apart), then you get an email with `"condition":"RetriesExhausted"` and the error message. Put it back to `3` afterwards.

<details>
<summary>Reference solution: the same with the CLI</summary>

```powershell
$REGION = "us-east-1"
$TOPIC  = (aws sns create-topic --name simventory-followup --region $REGION --query TopicArn --output text)

aws sns subscribe --topic-arn $TOPIC --protocol email --notification-endpoint manager@example.com --region $REGION
# ...then click the link in the confirmation email

aws iam put-role-policy --role-name simventory-followup-role --policy-name publish-followup-topic --policy-document file://publish-policy.json
```

`destinations.json`:

```json
{
  "OnSuccess": { "Destination": "arn:aws:sns:<region>:<account>:simventory-followup" },
  "OnFailure": { "Destination": "arn:aws:sns:<region>:<account>:simventory-followup" }
}
```

```powershell
aws lambda put-function-event-invoke-config --function-name simventory-followup --maximum-retry-attempts 2 --maximum-event-age-in-seconds 3600 --destination-config file://destinations.json --region $REGION
```
</details>

---

## Lesson 10: Schedule it with EventBridge Scheduler

**Why:** The last piece is the trigger. **EventBridge Scheduler** invokes a target at set times. It understands **time zones**, so "8:00" stays 8:00 local time when the clocks change. (Older EventBridge *rules* only work in UTC.) It invokes Lambda **asynchronously**, so your destinations fire.

**Your task:** **EventBridge → Scheduler → Schedules → Create schedule**:

| Setting | Value | Why |
|---|---|---|
| Name | `simventory-followup-daily` | |
| Occurrence | **Recurring schedule**, **cron-based** | |
| Cron expression | `0 8 ? * MON-FRI *` | minute 0, hour 8, any day of month, every month, Mon–Fri, any year |
| Time zone | yours, e.g. `America/New_York` | |
| Flexible time window | **Off** | "On" lets AWS run it up to N minutes late, to spread load |
| Target | **AWS Lambda → Invoke** → `simventory-followup` | |
| Payload | `{}` | |
| Retry policy | on: max age **1 hour**, retries **2** | |
| Permissions | **Create new role for this schedule** | Scheduler needs its own permission to invoke your function |

**Two kinds of retry:** Scheduler retries if it **can't hand the event to Lambda** (e.g. throttling). Lambda retries if **your code fails** (Lesson 9). They're separate settings for separate problems.

**Hints:**
- Cron fields in AWS are `minutes hours day-of-month month day-of-week year`. One of day-of-month and day-of-week must be `?`.
- To see it fire without waiting until tomorrow, create a second schedule: **One-time**, a few minutes from now, same target, with **Action after schedule completion: DELETE**.

**Check it works:**
- The schedule's details show the **next 10 trigger dates**, all weekdays at 8:00 in your time zone.
- After your one-time test fires: an email arrives, and `aws logs tail /aws/lambda/simventory-followup --since 15m` shows the run.

<details>
<summary>Reference solution: the same with the CLI</summary>

`trust-scheduler.json`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "Service": "scheduler.amazonaws.com" },
      "Action": "sts:AssumeRole",
      "Condition": { "StringEquals": { "aws:SourceAccount": "<account>" } }
    }
  ]
}
```

`invoke-followup.json`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "lambda:InvokeFunction", "Resource": "arn:aws:lambda:<region>:<account>:function:simventory-followup" }
  ]
}
```

`target.json`:

```json
{
  "Arn": "arn:aws:lambda:<region>:<account>:function:simventory-followup",
  "RoleArn": "arn:aws:iam::<account>:role/simventory-scheduler-role",
  "Input": "{}",
  "RetryPolicy": { "MaximumRetryAttempts": 2, "MaximumEventAgeInSeconds": 3600 }
}
```

```powershell
aws iam create-role --role-name simventory-scheduler-role --assume-role-policy-document file://trust-scheduler.json
aws iam put-role-policy --role-name simventory-scheduler-role --policy-name invoke-followup --policy-document file://invoke-followup.json

aws scheduler create-schedule --name simventory-followup-daily --schedule-expression "cron(0 8 ? * MON-FRI *)" --schedule-expression-timezone America/New_York --flexible-time-window Mode=OFF --target file://target.json --region us-east-1
```
</details>

---

## Lesson 11: Ship updates with a script

**Why:** Changing the job means: build → zip → upload → wait. That's four commands to remember, so put them in a script, as `deploy.ps1` does for the app.

**Your task:** write **`deploy-function.ps1`** in the project root that:

1. stops on any error (`$ErrorActionPreference = "Stop"`, and check `$LASTEXITCODE` after each native command)
2. runs `npm run typecheck`, then `npm run build:followup`
3. zips `dist/followup/index.js` into `dist/followup.zip`
4. uploads it with `aws lambda update-function-code`
5. waits with `aws lambda wait function-updated` until the new code is live
6. prints the function's `LastModified` and a reminder of how to watch the logs

**Hints:**
- Take `-Region` and `-FunctionName` as parameters with defaults, like `deploy.ps1`.
- `update-function-code --zip-file fileb://dist/followup.zip`. Note **`fileb://`** (binary), not `file://`.
- If you change the **database schema** (a new file in `drizzle/`), run the app's migrations (`.\deploy.ps1 -Tag vN -Migrate`) **before** deploying a function that relies on the change.

**Check it works:** add a field to the result (e.g. `checkedAt: new Date().toISOString()`), run `.\deploy-function.ps1`, test it in the console, and see the new field.

<details>
<summary>Reference solution: deploy-function.ps1</summary>

```powershell
<#
.SYNOPSIS
  Build, bundle and upload a new version of the follow-up Lambda function.
.EXAMPLE
  .\deploy-function.ps1
#>
param(
  [string]$Region = "us-east-1",
  [string]$FunctionName = "simventory-followup"
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Write-Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Assert-Exit($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)." } }

Write-Step "Type-checking"
npm run typecheck; Assert-Exit "typecheck"

Write-Step "Bundling"
npm run build:followup; Assert-Exit "build:followup"
Compress-Archive -Path dist\followup\index.js -DestinationPath dist\followup.zip -Force

Write-Step "Uploading to $FunctionName"
aws lambda update-function-code --function-name $FunctionName --zip-file fileb://dist/followup.zip --region $Region --query "CodeSize" --output text
Assert-Exit "update-function-code"
aws lambda wait function-updated --function-name $FunctionName --region $Region
Assert-Exit "waiting for the update"

$modified = aws lambda get-function-configuration --function-name $FunctionName --region $Region --query "LastModified" --output text
Write-Host "`nDeployed. LastModified: $modified" -ForegroundColor Green
Write-Host "Watch the next run with: aws logs tail /aws/lambda/$FunctionName --follow --region $Region"
```
</details>

---

## Lesson 12 (stretch): A readable email, and none on quiet days

**Why:** The JSON email works, but a manager wants to read "PO #12, Green Valley Produce, waiting 5 days, call Maria on 555-0101", with a link. And on days with nothing overdue, there should be no email at all. Your function can't send email itself (no internet, Lesson 6). But a destination can be **another Lambda function**, and that one doesn't need to be in the VPC, because it never touches the database. It receives the result, formats it, and publishes it to SNS.

```
Scheduler ─▶ simventory-followup (VPC, DB) ──on success──▶ simventory-followup-notify (no VPC) ─▶ SNS ─▶ email
                                           ──on failure──▶ SNS (raw JSON is fine for errors)
```

**Your task:**

1. `npm install -D @aws-sdk/client-sns`. The Node.js 22 Lambda runtime already includes the AWS SDK v3, so you only need it for types and local builds. Leave it out of the bundle with `--external:@aws-sdk/*`.
2. Write **`functions/followup-notify/index.ts`**. Its event is the destination record: `{ requestContext: { condition }, responsePayload: FollowUpResult, ... }`. Import `FollowUpResult` from `../followup/index` with `import type`, so none of that code is bundled.
   - If `responsePayload.overdue` is empty, log "nothing overdue" and return.
   - Otherwise build a plain-text message: for each order, the PO number, supplier, days waiting, contact name, phone, email and a link to `${APP_URL}/orders/${id}`.
   - Publish it with `SNSClient` + `PublishCommand` to `process.env.TOPIC_ARN`, with a `Subject` like "Simventory: 2 orders not yet received" (at most 100 characters).
3. Add a build script `build:notify` (like `build:followup`, plus `--external:@aws-sdk/*`, writing to `dist/followup-notify/index.js`).
4. Create a role `simventory-followup-notify-role` with **`AWSLambdaBasicExecutionRole`**, plus an inline `sns:Publish` on the topic.
5. Create the function `simventory-followup-notify`: Node.js 22.x, arm64, that role, **no VPC**, env vars `TOPIC_ARN` and `APP_URL` (`http://<alb-dns-name>`).
6. Give `simventory-followup-role` an inline policy allowing `lambda:InvokeFunction` on `simventory-followup-notify`.
7. Change **`simventory-followup`'s on-success destination** to the Lambda function `simventory-followup-notify`. Keep on-failure pointing at the SNS topic.

**Check it works:** with `OVERDUE_DAYS=0` and at least one sent order, an async invoke sends a readable email whose links open the orders. With `OVERDUE_DAYS=3` and nothing overdue, **no email arrives**, and the notify function's logs say "nothing overdue".

<details>
<summary>Reference solution: functions/followup-notify/index.ts</summary>

```ts
import { PublishCommand, SNSClient } from "@aws-sdk/client-sns";
import type { FollowUpResult } from "../followup/index";

/** What Lambda sends to a destination after an asynchronous run. */
type DestinationEvent = {
  timestamp: string;
  requestContext: { condition: string; functionArn: string };
  responsePayload: FollowUpResult;
};

const sns = new SNSClient({});

export async function handler(event: DestinationEvent) {
  const { overdue, overdueDays } = event.responsePayload;
  if (!overdue.length) {
    console.log("Nothing overdue; nothing to send.");
    return;
  }

  const appUrl = process.env.APP_URL ?? "";
  const count = overdue.length;
  const plural = count === 1 ? "order" : "orders";

  const blocks = overdue.map((o) => {
    const days = `${o.daysWaiting} day${o.daysWaiting === 1 ? "" : "s"}`;
    const contact = [o.contactName, o.phone, o.email].filter(Boolean).join(", ");
    return [
      `PO #${o.purchaseOrderId}: ${o.supplier}, waiting ${days} ($${o.total.toFixed(2)})`,
      `  Contact: ${contact || "no contact details on file"}`,
      `  ${appUrl}/orders/${o.purchaseOrderId}`,
    ].join("\n");
  });

  const message = [
    `${count} purchase ${plural} sent ${overdueDays}+ days ago ${count === 1 ? "hasn't" : "haven't"} been received yet.`,
    "",
    ...blocks,
    "",
    `All sent orders: ${appUrl}/orders?status=ordered`,
  ].join("\n");

  await sns.send(
    new PublishCommand({
      TopicArn: process.env.TOPIC_ARN,
      Subject: `Simventory: ${count} ${plural} not yet received`,
      Message: message,
    }),
  );
  console.log(`Sent reminder for ${count} ${plural}.`);
}
```

Build script:

```json
"build:notify": "esbuild functions/followup-notify/index.ts --bundle --platform=node --target=node22 --format=cjs --external:@aws-sdk/* --outfile=dist/followup-notify/index.js"
```
</details>

---

## Lesson 13: Costs, cleanup and troubleshooting

### Rough costs (check the current AWS pricing pages)

| Resource | Approx. |
|---|---|
| Lambda: ~22 runs a month × about a second × 256 MB | well under $0.01 / month, and inside the free tier |
| EventBridge Scheduler | free for the first 14 million invocations a month |
| SNS email | first 1,000 emails a month free |
| CloudWatch Logs (`/aws/lambda/...`) | cents |
| Lambda network interfaces in your VPC | free |
| *Not used:* NAT gateway / interface endpoints | *would be ~$32 / ~$7+ a month: see [Lesson 6](#lesson-6-networking-a-function-with-no-internet)* |

### Tear down (in this order)

1. **EventBridge Scheduler:** delete `simventory-followup-daily` (and any leftover one-time schedule).
2. **Lambda:** delete `simventory-followup` (and `simventory-followup-notify`).
3. **SNS:** delete the topic `simventory-followup` (its subscriptions go with it).
4. **IAM → Roles:** delete `simventory-followup-role`, `simventory-followup-notify-role` and the scheduler's role (the console names it `Amazon_EventBridge_Scheduler_LAMBDA_...`).
5. **CloudWatch → Log groups:** delete `/aws/lambda/simventory-followup` and `/aws/lambda/simventory-followup-notify`.
6. **EC2 → Security groups:** remove the 5432-from-`simventory-fn-sg` rule from `simventory-db-sg`, then delete `simventory-fn-sg`. ⚠ Lambda releases its network interfaces **up to 20–40 minutes** after the function is deleted. Until then the delete fails with "has a dependent object". Wait and retry.

If you also tear down the Docker guide's resources, do this first: its RDS and security groups are what this function connects to.

### Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `Task timed out after 3.00 seconds` | Default timeout | Configuration → General → timeout **30 s** ([Lesson 8](#lesson-8-create-the-function)) |
| Times out after 30 s, or `CONNECT_TIMEOUT` / `connect ETIMEDOUT ...:5432` | The function can't reach RDS | Function attached to the **same VPC** as RDS; `simventory-db-sg` allows 5432 **from `simventory-fn-sg`**; the function uses `simventory-fn-sg` ([Lesson 6](#lesson-6-networking-a-function-with-no-internet)) |
| Creating the function fails: "…does not have permissions to call CreateNetworkInterface on EC2" | Role has only basic logging permissions | Attach `AWSLambdaVPCAccessExecutionRole` ([Lesson 7](#lesson-7-the-execution-role)) |
| `Runtime.ImportModuleError: Cannot find module 'index'` | `index.js` isn't at the root of the zip, or the handler name is wrong | `tar -tf dist\followup.zip` shows just `index.js`; handler is `index.handler` |
| `Cannot find module 'postgres'` / `'drizzle-orm'` | You zipped the TypeScript or an unbundled file | Zip the **esbuild output** ([Lesson 5](#lesson-5-bundle-it-for-lambda)) |
| `Dynamic require of "x" is not supported` | Bundled as ESM | Use `--format=cjs` and `index.js` |
| `DATABASE_URL is not set.` | Env var missing (or, locally, `.env` not loaded) | Set it in Configuration → Environment variables. Locally, use the npm script, which passes `--env-file-if-exists=.env`. |
| `OVERDUE_DAYS must be a whole number, 0 or more.` | Typo in the env var (or still set in your PowerShell window) | Fix it in the function's configuration; locally, `Remove-Item Env:OVERDUE_DAYS` |
| `no pg_hba.conf entry ... no encryption` | Missing SSL | The URL must end in `?sslmode=require` |
| `password authentication failed` | Password changed or has special characters | Copy the URL from the secret again. URL-encode symbols (`@` → `%40`). |
| Locally: `ECONNREFUSED 127.0.0.1:5432` | Database container isn't running | `docker compose up -d db` |
| `"overdue": []` but you're sure an order is late | It's still a draft (never sent), or it was sent less than `OVERDUE_DAYS` days ago | Check its status and sent date on the order page. Try `OVERDUE_DAYS=0`. |
| No email at all | Subscription not confirmed; or you used the console **Test** button (synchronous: destinations don't fire); or the role lacks `sns:Publish` | Confirm the subscription; invoke with `--invocation-type Event`; check the inline policy ([Lesson 9](#lesson-9-email-the-result-with-sns-and-destinations)) |
| Email from a manual async invoke works, but nothing at 8:00 | Schedule disabled, wrong time zone, or the Scheduler role can't invoke the function | Check the schedule's next trigger dates and its role; look for `lambda:InvokeFunction` on the right ARN |
| The failure email takes ~5+ minutes | Lambda retries twice before giving up | Expected. Lower the retry attempts while testing. |
| Two identical emails one morning | AWS delivered the event twice ("at least once") | Harmless: the job only reads ([Lesson 2](#lesson-2-decide-exactly-what-the-job-does)) |
| `next build` / `docker build` fails with a type error in `functions/` | `tsconfig.json` includes every `.ts` file, so the app's build type-checks the functions too | Fix the error, and run `npm run typecheck` before pushing |
| Can't delete `simventory-fn-sg`: "has a dependent object" | Lambda's network interfaces haven't been released yet | Wait 20–40 minutes after deleting the function, then retry |
| PowerShell shows garbled characters in `aws logs tail` | Windows console encoding | `$env:PYTHONUTF8 = "1"` before the command |

**Where to look first:** `aws logs tail /aws/lambda/simventory-followup --since 1h`, or **Lambda → Monitor → View CloudWatch logs**. Every run logs its result as one JSON line, followed by a `REPORT` line with its duration and memory use.
