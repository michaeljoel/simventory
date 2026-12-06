# Simventory

Simple inventory management for restaurants: track ingredients and supplies, see what's running low, order from suppliers and receive deliveries into stock.

Built with **Next.js 16**, **PostgreSQL** (via Drizzle ORM), **shadcn/ui** and **Tailwind CSS 4**. It's designed to be packaged in a Docker container and deployed to **AWS ECS Fargate** with **Amazon RDS**, plus a scheduled **AWS Lambda** job that emails managers about late deliveries.

Four step-by-step guides cover the AWS side:

- **[CONTAINERIZE.md](CONTAINERIZE.md)**: Docker, Docker Compose, ECR, RDS, Secrets Manager, a load balancer and ECS Fargate
- **[SERVERLESS.md](SERVERLESS.md)**: the order follow-up reminder, built with Lambda, SNS, Lambda destinations and EventBridge Scheduler
- **[PIPELINE.md](PIPELINE.md)**: a GitHub Actions pipeline that tests the image and deploys every push to `main`, with keyless AWS access (OIDC) and an approval step for database migrations
- **[OPERATIONS.md](OPERATIONS.md)**: running it safely: structured logs, CloudWatch alarms for error rates, failed logins and failed functions, security hardening, and a budget that matches the real cost

## Features

| Area | What you can do |
|---|---|
| **Dashboard** | Items tracked, low-stock count, total stock value, open orders, the most urgent low items and recent stock changes |
| **Inventory** | Search and filter items, add and edit them (unit, par level, cost, category, supplier), adjust stock (add, remove, or set a counted amount) with a note |
| **Item history** | Every quantity change is logged: who, when, why, and which purchase order |
| **Suppliers** | Contact details and notes, plus a one-click "new order" |
| **Purchase orders** | Draft → sent → received. New orders are pre-filled with what's needed to bring low items back to par. Receiving adds stock in one transaction. |
| **Users and roles** | **Managers** can do everything. **Staff** can view everything, adjust stock and receive deliveries. |
| **Follow-up reminders** | Every weekday morning, a Lambda function finds orders sent to a supplier 3 or more days ago and still not received. It emails managers each supplier's contact details and a link to the order. Nothing is sent on days when no order is late. |

"Low stock" means quantity on hand is at or below the item's **par level** (the amount you want on the shelf).

## Run it locally

You need **Node.js 22+** and a **PostgreSQL 16** database. The easiest way to get a database is a Docker container; [CONTAINERIZE.md, Lesson 2](CONTAINERIZE.md#lesson-2-run-the-database-in-a-container) walks you through it.

```bash
npm install
cp .env.example .env        # then edit DATABASE_URL and SESSION_PASSWORD
npm run db:migrate          # create the tables
npm run db:seed             # demo restaurant data and two logins
npm run dev                 # http://localhost:3000
```

Demo logins created by the seed:

| Email | Password | Role |
|---|---|---|
| `manager@simventory.local` | `manager123` | Manager |
| `staff@simventory.local` | `staff123` | Staff |

Change these (or set `SEED_MANAGER_PASSWORD` / `SEED_STAFF_PASSWORD` before seeding) on anything that's reachable from the internet.

### Or run everything in Docker

[compose.yaml](compose.yaml) runs both the database and the app. Set `SESSION_PASSWORD` in your shell or `.env` first:

```bash
docker compose up -d --build                        # db on :5432, app on http://localhost:3000
docker compose run --rm app node scripts/migrate.mjs
docker compose run --rm app node scripts/seed.mjs
```

`docker compose down` stops everything; add `-v` to also delete the database. [CONTAINERIZE.md, Lesson 4](CONTAINERIZE.md#lesson-4-both-containers-with-docker-compose) explains the setup.

## Configuration

All configuration comes from **environment variables**, so the same image runs anywhere:

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string. Add `?sslmode=require` for Amazon RDS. |
| `SESSION_PASSWORD` | yes | Secret used to encrypt the login cookie, at least 32 characters |
| `COOKIE_SECURE` | no | Set to `true` only when served over HTTPS (default `false`) |
| `PORT` / `HOSTNAME` | no | Where the production server listens (default `3000` / all interfaces in a container) |
| `DATABASE_POOL_MAX` | no | Max database connections per container (default `10`) |
| `TZ` | no | Time zone for dates shown in the app, e.g. `America/New_York` (containers default to UTC) |

The follow-up Lambda functions have their own environment variables, set on each function in AWS:

| Function | Variable | Description |
|---|---|---|
| `simventory-followup` | `DATABASE_URL` | Same connection string as the app |
| `simventory-followup` | `OVERDUE_DAYS` | Days after sending before an order counts as late (default `3`; `0` lists every sent order, which helps when testing) |
| `simventory-followup-notify` | `TOPIC_ARN` | The SNS topic that emails the managers |
| `simventory-followup-notify` | `APP_URL` | Base URL of the app, used for the order links in the email |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Production build. Outputs a self-contained server to `.next/standalone`. No database needed. |
| `npm run start` | Runs the production build (`next start`) |
| `npm run db:migrate` | Applies the SQL migrations in `drizzle/` |
| `npm run db:seed` | Loads demo data (only on an empty database) |
| `npm run db:generate` | After editing `db/schema.ts`: generates a new migration file |
| `npm run db:studio` | Opens Drizzle Studio to browse the database |
| `npm run lint` / `npm run typecheck` | Biome and TypeScript checks |
| `npm run format` | Formats the code with Biome |
| `npm run followup:local` | Runs the follow-up check against the database in `.env` and prints the late orders |
| `npm run build:followup` / `npm run build:notify` | Bundles each Lambda function into a single file under `dist/` with esbuild |

## Deploying

Once the pipeline from [PIPELINE.md](PIPELINE.md) is set up, every push to `main` is tested and deployed automatically. A push that adds database migrations waits until you approve it with a manual run of the workflow. The scripts below are still useful for rollbacks and for deploying by hand.

Both scripts are PowerShell. They expect the AWS resources from the guides to exist already. The default region is `us-east-1`; pass `-region` to change it.

| Command | What it does |
|---|---|
| `.\deploy.ps1 -tag v2` | Builds the image, pushes it to ECR, registers a new task definition revision, rolls out the ECS service and checks `/api/health` |
| `.\deploy.ps1 -tag v3 -migrate` | The same, but first runs the database migrations as a one-off Fargate task (use it when `drizzle/` has new files) |
| `.\deploy.ps1 -rollback 3` | Points the service back at task definition revision 3, with no build |
| `.\deploy-function.ps1` | Type-checks, bundles and uploads a new version of the `simventory-followup` Lambda function |

## Project layout

```
app/
  (app)/            pages behind the login: dashboard, inventory, suppliers, orders, users
  login/            sign-in page
  api/health/       GET /api/health: 200 when the app can reach the database
components/         app components; components/ui/ holds the shadcn/ui components
db/                 schema.ts (tables) and index.ts (connection from DATABASE_URL)
drizzle/            generated SQL migrations
lib/
  dal.ts            data access layer: who is logged in, and their role
  queries.ts        all database reads (each checks the session first)
  actions/          Server Actions: all database writes (each re-checks the role)
  session.ts        encrypted cookie session (iron-session)
functions/
  followup/         Lambda: finds late purchase orders (runs in the VPC, next to the database)
  followup-notify/  Lambda: turns that list into an email and publishes it to SNS
proxy.ts            redirects to /login when there's no session cookie
scripts/            migrate.mjs and seed.mjs: plain Node, so they also run in the container
Dockerfile          multi-stage build of the standalone Next.js server
compose.yaml        local Postgres and app containers
deploy.ps1          builds, pushes and rolls out the app on ECS
deploy-function.ps1 bundles and uploads the follow-up Lambda function
```

### How the pieces fit

- **Reads** happen in Server Components through `lib/queries.ts`. Data is always read fresh. With Next 16's Cache Components, anything that reads the session or the database sits inside a `<Suspense>` boundary, so the page shell loads instantly and data streams in.
- **Writes** are Server Actions in `lib/actions/`. Each one checks the user's role on the server; hiding a button in the UI is not security.
- **Stock changes** always update `items.quantity_on_hand` and insert a `stock_movements` row in the same database transaction, so the history always adds up.
- **The follow-up job** reads the database directly rather than through `lib/queries.ts`, because those queries require a logged-in session and a schedule has none. It only reads, so it does no harm if AWS runs it twice. It's split into two functions so that the one inside the VPC needs no internet access: Lambda passes its result to `followup-notify`, which runs outside the VPC and can reach SNS.
