# Simventory

Simple inventory management for restaurants: track ingredients and supplies, see what's running low, order from suppliers and receive deliveries into stock.

Built with **Next.js 16**, **PostgreSQL** (via Drizzle ORM), **shadcn/ui** and **Tailwind CSS 4**. It's designed to be packaged in a Docker container and deployed to **AWS ECS Fargate** with **Amazon RDS**. See **[CONTAINERIZE.md](CONTAINERIZE.md)** for the step-by-step guide.

## Features

| Area | What you can do |
|---|---|
| **Dashboard** | Items tracked, low-stock count, total stock value, open orders, the most urgent low items and recent stock changes |
| **Inventory** | Search and filter items, add and edit them (unit, par level, cost, category, supplier), adjust stock (add, remove, or set a counted amount) with a note |
| **Item history** | Every quantity change is logged: who, when, why, and which purchase order |
| **Suppliers** | Contact details and notes, plus a one-click "new order" |
| **Purchase orders** | Draft → sent → received. New orders are pre-filled with what's needed to bring low items back to par. Receiving adds stock in one transaction. |
| **Users and roles** | **Managers** can do everything. **Staff** can view everything, adjust stock and receive deliveries. |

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
proxy.ts            redirects to /login when there's no session cookie
scripts/            migrate.mjs and seed.mjs: plain Node, so they also run in the container
```

### How the pieces fit

- **Reads** happen in Server Components through `lib/queries.ts`. Data is always read fresh. With Next 16's Cache Components, anything that reads the session or the database sits inside a `<Suspense>` boundary, so the page shell loads instantly and data streams in.
- **Writes** are Server Actions in `lib/actions/`. Each one checks the user's role on the server; hiding a button in the UI is not security.
- **Stock changes** always update `items.quantity_on_hand` and insert a `stock_movements` row in the same database transaction, so the history always adds up.
