# Containerizing and deploying Simventory

This guide teaches you to package Simventory into Docker containers and run it on **AWS ECS Fargate**, with the database on **Amazon RDS**. You write the files and run the commands yourself. Each lesson has:

- **Why**: the idea behind the step
- **Your task**: what to build or run
- **Hints**: nudges, not answers
- **Check it works**: how you know you're done
- **Reference solution**: collapsed. Try first, then peek if you're stuck.

When you're finished, your PC isn't involved at all: the app container runs on Fargate, the database runs on RDS, and anyone with the URL can use it.

```
                         AWS (your account)
   Browser ──HTTP:80──▶  Application Load Balancer
                              │  (only the ALB can reach the app)
                              ▼  port 3000
                         ECS Fargate task ── "app" container (your Docker image from ECR)
                              │  (only the app can reach the database)
                              ▼  port 5432
                         Amazon RDS for PostgreSQL
```

**Commands are shown for PowerShell on Windows.** Where Git Bash or macOS/Linux differ, there's a note.

---

## Contents

- [Before you start](#before-you-start)
- [Lesson 1: Docker in 10 minutes](#lesson-1-docker-in-10-minutes)
- [Lesson 2: Run the database in a container](#lesson-2-run-the-database-in-a-container)
- [Lesson 3: Write the app's Dockerfile](#lesson-3-write-the-apps-dockerfile)
- [Lesson 4: Both containers with Docker Compose](#lesson-4-both-containers-with-docker-compose)
- [Lesson 5: Getting ready for the cloud](#lesson-5-getting-ready-for-the-cloud)
- [Lesson 6: Push your image to Amazon ECR](#lesson-6-push-your-image-to-amazon-ecr)
- [Lesson 7: Security groups](#lesson-7-security-groups)
- [Lesson 8: Create the database on Amazon RDS](#lesson-8-create-the-database-on-amazon-rds)
- [Lesson 9: Store secrets and write the task definition](#lesson-9-store-secrets-and-write-the-task-definition)
- [Lesson 10: Load balancer and ECS service](#lesson-10-load-balancer-and-ecs-service)
- [Lesson 11: Run migrations and the seed on Fargate](#lesson-11-run-migrations-and-the-seed-on-fargate)
- [Lesson 12: Costs, cleanup and troubleshooting](#lesson-12-costs-cleanup-and-troubleshooting)

---

## Before you start

Install:

1. **Docker Desktop**: <https://www.docker.com/products/docker-desktop/>. Use the WSL 2 backend on Windows. Start it and wait until it says "Engine running".
2. **AWS CLI v2**: <https://aws.amazon.com/cli/>. Then run `aws configure` with an access key for an IAM user (not your root account). Pick one region, e.g. `us-east-1`, and **use the same region for everything** in this guide.
3. **Node.js 22+** (you already have it).

Check:

```powershell
docker --version
docker run --rm hello-world
aws sts get-caller-identity
```

`hello-world` should print "Hello from Docker!". `get-caller-identity` should print your AWS account number. You'll need that number later, so note it down.

> **Cost warning.** Lessons 1–5 are free. From Lesson 6 on you create AWS resources that cost money. A Fargate task, a small RDS instance and a load balancer come to roughly **$1–1.50 per day**. New AWS accounts get free-tier credits. Set up the budget alert in [Lesson 12](#set-a-budget-alert) **before** Lesson 6, and tear everything down when you're done.

---

## Lesson 1: Docker in 10 minutes

**Why:** Containers bundle your app *and* everything it needs (Node.js, libraries, OS files) into one package that runs the same way on your laptop and on AWS. "It works on my machine" stops being a problem.

Key words:

| Term | Meaning | Analogy |
|---|---|---|
| **Image** | A read-only template: OS files + Node + your built app | A recipe / a class |
| **Container** | A running instance of an image | A meal cooked from the recipe / an object |
| **Dockerfile** | Instructions to build an image, one step per line | The recipe's steps |
| **Layer** | Each Dockerfile step creates a cached layer. Unchanged steps are reused. | Prep work you don't redo |
| **Registry** | Where images are stored and shared (Docker Hub, Amazon ECR) | A cookbook library |
| **Port mapping** `-p 8080:3000` | Traffic to your PC's port 8080 goes to the container's port 3000 | A forwarding address |
| **Volume** | Storage that outlives the container (containers lose their files when removed) | An external hard drive |
| **Environment variable** `-e KEY=value` | Configuration passed in at start time, not baked into the image | Settings on a dial |

**Your task:** try these and see what each one does:

```powershell
docker run --rm -it node:22-alpine node -e "console.log('Hello from', process.platform, process.version)"
docker images
docker run -d --name web -p 8080:80 nginx:alpine
docker ps
# open http://localhost:8080 in your browser
docker logs web
docker stop web
docker rm web
```

**Check it works:** You saw "Hello from linux v22…" even though you're on Windows. That's the point: the container is a small Linux environment.

---

## Lesson 2: Run the database in a container

**Why:** Before containerizing your own code, use someone else's image. The official `postgres` image gives you a real database in one command, with nothing installed on Windows. This is also how you'll develop locally from now on.

**Your task:**

1. Start a `postgres:16-alpine` container named `simventory-db` that:
   - sets the user, password and database name to `simventory` (the image reads `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB`)
   - maps port **5432** on your PC to 5432 in the container
   - stores its data in a **named volume** called `simventory-pgdata`, mounted at `/var/lib/postgresql/data`
   - runs in the background
2. In the project, copy `.env.example` to `.env`. Its `DATABASE_URL` already points at `localhost:5432`. Generate a real `SESSION_PASSWORD`:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Create the tables, load demo data and start the app:
   ```powershell
   npm run db:migrate
   npm run db:seed
   npm run dev
   ```

**Hints:**
- `docker run --help` lists the flags. You need `-d`, `--name`, `-e` (once per variable), `-p` and `-v`.
- A named volume is written `-v volume-name:/path/in/container`.
- Pin the version (`postgres:16-alpine`, not `postgres:latest`) so it matches what you'll run on RDS. Version 18+ images also store data in a different folder.

**Check it works:**
- `docker ps` shows `simventory-db` as "Up".
- `docker exec -it simventory-db psql -U simventory -c "\dt"` lists tables like `items` and `users`.
- <http://localhost:3000> loads and you can log in as `manager@simventory.local` / `manager123`.
- **Volume test:** `docker rm -f simventory-db`, then run the same `docker run` command again. Your data is still there, because it lives in the volume, not the container.

<details>
<summary>Reference solution</summary>

```powershell
docker run -d --name simventory-db -e POSTGRES_USER=simventory -e POSTGRES_PASSWORD=simventory -e POSTGRES_DB=simventory -p 5432:5432 -v simventory-pgdata:/var/lib/postgresql/data postgres:16-alpine
```

Useful commands:

```powershell
docker logs simventory-db          # "database system is ready to accept connections"
docker stop simventory-db          # stop (data kept)
docker start simventory-db         # start again
docker volume ls                   # see simventory-pgdata
```
</details>

---

## Lesson 3: Write the app's Dockerfile

**Why:** Now you package **your** code. The goal is a small, secure image that starts fast and contains only what's needed to *run* the app, not to build it.

### What the app already does to make this easy

You don't need to change any app code. It was built to be container-friendly:

| Feature | Where | Why it matters for containers |
|---|---|---|
| `output: "standalone"` | `next.config.ts` | `npm run build` produces `.next/standalone/`, a small folder with `server.js` and only the `node_modules` it needs. Your image copies this instead of all of `node_modules`. |
| Config only from env vars | `db/index.ts`, `lib/session.ts` | The same image runs locally and on AWS. You just pass different variables. |
| Build needs no database | the pages read data at request time | `docker build` has no database to talk to, so the build must not need one |
| `/api/health` | `app/api/health/route.ts` | Docker and the AWS load balancer use it to check the container is healthy |
| `scripts/migrate.mjs`, `scripts/seed.mjs` | `scripts/` | Plain JavaScript, copied into the standalone folder by `next.config.ts`, so you can run them **inside the image** with `node` |

Try it outside Docker first, so you know what goes in the image:

```powershell
npm run build
dir .next\standalone
```

You'll see `server.js`, `package.json`, a trimmed `node_modules`, plus `scripts/` and `drizzle/`. Two things are **not** copied, because Next expects a CDN to serve them, and you'll copy them yourself: `public/` and `.next/static/`.

### Your task

Create two files in the project root.

**1. `.dockerignore`**: what *not* to send to Docker when building. Think about:
- `node_modules`: it's huge, and on Windows it contains Windows-only binaries that won't work in Linux. The image installs its own.
- `.next`: build output. The image builds its own.
- `.env` and other secrets: **never** bake secrets into an image. Anyone who can pull the image can read them.
- `.git`, editor folders, logs, `*.md`.

**2. `Dockerfile`**: a **multi-stage build** with three stages, all `FROM node:22-alpine`:

| Stage | Job | Key steps |
|---|---|---|
| `deps` | Install dependencies | Copy **only** `package.json` and `package-lock.json`, then `npm ci` |
| `builder` | Build the app | Copy `node_modules` from `deps`, copy the source, `npm run build` |
| `runner` | The final, small image | Copy `.next/standalone`, `.next/static` and `public` from `builder`. Set env vars. Run as a non-root user. Start `node server.js`. |

Only the last stage ends up in the final image. The compilers, dev dependencies and source code from earlier stages are thrown away.

**Hints:**
- Copying `package*.json` *before* the rest of the source is a layer-caching trick: if you only change a `.tsx` file, Docker reuses the cached `npm ci` layer, and rebuilds take seconds instead of minutes.
- `npm ci` installs exactly what's in `package-lock.json`, so the build is reproducible.
- Copy targets inside the runner:
  - `.next/standalone` → `./` (the image's working directory)
  - `.next/static` → `./.next/static`
  - `public` → `./public`
- In the runner, set `ENV NODE_ENV=production`, `PORT=3000` and **`HOSTNAME=0.0.0.0`**. Docker sets `HOSTNAME` to the container's ID by default, and Next's `server.js` listens on whatever `HOSTNAME` says. `0.0.0.0` means "listen on every network interface", which is what you want in a container. (**ECS Fargate overrides this** with the task's own hostname, so you'll set it again in the task definition in [Lesson 9](#9c-create-the-task-definition).)
- Create a user with `addgroup`/`adduser` (Alpine's commands), `--chown` the copied files to it, and switch with `USER`. If someone breaks into the app, they aren't root.
- `EXPOSE 3000` documents the port. `CMD ["node", "server.js"]` starts the app.
- Bonus: add a `HEALTHCHECK` that requests `http://127.0.0.1:3000/api/health`. Alpine includes `wget`.

**Build and run it:**

```powershell
docker build -t simventory:dev .
docker images simventory           # how big is it? Around 300 MB is normal (Node itself is ~150 MB)
```

Now run it. This is where you'll learn **container networking**. Try this first. It fails, and that's the lesson:

```powershell
docker run --rm -p 3000:3000 -e DATABASE_URL=postgres://simventory:simventory@localhost:5432/simventory -e SESSION_PASSWORD=<your 64-char secret> simventory:dev
```

Open <http://localhost:3000> and try to log in. You'll get an error, and the logs mention `ECONNREFUSED 127.0.0.1:5432`. **Why?** Inside a container, `localhost` means *that container itself*, not your PC, and there's no Postgres inside the app container.

Fix it the proper way: put both containers on the same **user-defined Docker network**. Containers on the same network can reach each other **by container name**.

**Check it works:**
- The app container logs `✓ Ready` and <http://localhost:3000> works with your Lesson 2 data.
- <http://localhost:3000/api/health> returns `{"status":"ok","database":"up"}`.
- You can run migrations from inside the image: `docker run --rm --network simventory-net -e DATABASE_URL=... simventory:dev node scripts/migrate.mjs`.
- `docker exec -it <app-container> whoami` prints `nextjs`, not `root`.

<details>
<summary>Reference solution: .dockerignore</summary>

```gitignore
# Dependencies and build output: the image creates its own (Linux) versions
node_modules
.next
out
build

# Secrets: never bake into an image
.env
.env.*
!.env.example

# Not needed to build or run
.git
.gitignore
.vscode
.idea
*.md
npm-debug.log*
Dockerfile
.dockerignore
docker-compose*.yml
compose*.yml
```
</details>

<details>
<summary>Reference solution: Dockerfile</summary>

```dockerfile
# syntax=docker/dockerfile:1

# ---------- 1. deps: install node_modules (cached unless package files change)
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---------- 2. builder: compile the Next.js app
FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---------- 3. runner: the small image that actually runs in production
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Run as an unprivileged user, not root
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

# The standalone server (includes scripts/ and drizzle/ for migrations)
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
# Static assets that standalone doesn't copy by itself
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]
```
</details>

<details>
<summary>Reference solution: running it on a Docker network</summary>

```powershell
docker network create simventory-net

# Recreate the database on the network (the volume keeps your data)
docker rm -f simventory-db
docker run -d --name simventory-db --network simventory-net -e POSTGRES_USER=simventory -e POSTGRES_PASSWORD=simventory -e POSTGRES_DB=simventory -p 5432:5432 -v simventory-pgdata:/var/lib/postgresql/data postgres:16-alpine

# The app reaches the database by its container name: simventory-db
docker run -d --name simventory-app --network simventory-net -p 3000:3000 -e DATABASE_URL=postgres://simventory:simventory@simventory-db:5432/simventory -e SESSION_PASSWORD=<your secret> simventory:dev

docker logs -f simventory-app
```

Quick alternative (Docker Desktop only): use `host.docker.internal` instead of `localhost` in `DATABASE_URL` to reach your PC from inside a container. Fine for a quick test, but the network approach is what Compose and AWS do.
</details>

---

## Lesson 4: Both containers with Docker Compose

**Why:** Those `docker run` commands are long and easy to get wrong. **Docker Compose** describes your whole setup (services, network, volumes, env vars) in one YAML file. Then `docker compose up` starts everything. Compose also creates a network automatically, and each service is reachable by its **service name**.

**Your task:** create `compose.yaml` in the project root with:

- a `db` service:
  - image `postgres:16-alpine`
  - the three `POSTGRES_*` variables
  - a named volume for `/var/lib/postgresql/data`
  - port 5432 published (handy for `npm run dev`)
  - a **healthcheck** using `pg_isready`
- an `app` service:
  - `build: .` (uses your Dockerfile)
  - port 3000
  - `DATABASE_URL` pointing at host **`db`**
  - `SESSION_PASSWORD`
  - `depends_on` the db with `condition: service_healthy`, so the app doesn't start before Postgres is ready
- a top-level `volumes:` section declaring the named volume

Keep the secret out of the YAML: put `SESSION_PASSWORD=...` in a file called `.env` next to `compose.yaml` (Compose reads it automatically), and reference it as `${SESSION_PASSWORD}`.

Don't add `?sslmode=require` to the local `DATABASE_URL`. The `postgres` container doesn't have SSL turned on, so the app would fail to connect. `sslmode` only goes on the RDS connection string ([Lesson 8](#lesson-8-create-the-database-on-amazon-rds)).

**Hints:**
- Stop and remove your Lesson 3 containers first (`docker rm -f simventory-app simventory-db`) so the ports are free.
- Run one-off commands in a service's image with `docker compose run --rm app <command>`.

**Check it works:**

```powershell
docker compose up -d --build
docker compose ps                                   # db shows "healthy"
docker compose run --rm app node scripts/migrate.mjs
docker compose run --rm app node scripts/seed.mjs
docker compose logs -f app
```

Then visit <http://localhost:3000>. `docker compose down` stops everything; `docker compose down -v` also deletes the database volume.

<details>
<summary>Reference solution: compose.yaml</summary>

```yaml
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: simventory
      POSTGRES_PASSWORD: simventory
      POSTGRES_DB: simventory
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U simventory -d simventory"]
      interval: 5s
      timeout: 3s
      retries: 10

  app:
    build: .
    ports:
      - "3000:3000"
    environment:
      DATABASE_URL: postgres://simventory:simventory@db:5432/simventory
      SESSION_PASSWORD: ${SESSION_PASSWORD}
      COOKIE_SECURE: "false"
      # TZ: America/New_York      # optional: show times in your time zone
    depends_on:
      db:
        condition: service_healthy

volumes:
  pgdata:
```
</details>

---

## Lesson 5: Getting ready for the cloud

**Why the database moves out of a container in production.** You *could* run Postgres as a container on Fargate, but Fargate's disk is **temporary**: whenever a task stops, is replaced or restarts, its files are gone, and so is your database. **Amazon RDS** is Postgres run for you, on durable storage, with automatic backups. So in the cloud:

| Piece | Local (Lesson 4) | AWS |
|---|---|---|
| App | `app` container | Same image, on ECS Fargate |
| Database | `db` container + volume | Amazon RDS for PostgreSQL |
| Config | `.env` / `compose.yaml` | ECS task definition + Secrets Manager |
| Finding the DB | service name `db` | RDS endpoint hostname |
| Getting traffic in | `-p 3000:3000` | Application Load Balancer |

Only one thing changes in the app: its **environment variables**. That's why the config was kept out of the code.

**CPU architecture.** Fargate runs `linux/amd64` (x86) by default. On a normal Windows PC, Docker already builds amd64. On an Apple Silicon Mac it builds `arm64`, and the task would crash with `exec format error`. Be explicit:

```powershell
docker build --platform linux/amd64 -t simventory:latest .
```

**Two production settings to understand:**
- **`?sslmode=require`**: RDS for Postgres 15+ only accepts encrypted connections. Add this to the end of `DATABASE_URL`.
- **`COOKIE_SECURE`**: your load balancer will serve plain **HTTP** (HTTPS needs a domain name and a certificate). Browsers silently drop `Secure` cookies over HTTP, which would make login fail, so leave `COOKIE_SECURE=false`. Set it to `true` if you later add HTTPS.

---

## Lesson 6: Push your image to Amazon ECR

**Why:** Fargate can't see images on your PC. It pulls them from a registry. **Amazon ECR** (Elastic Container Registry) is AWS's private registry.

**Your task:**
1. Create a private ECR repository named `simventory`, using the console (ECR → Create repository) or the CLI.
2. Log Docker in to ECR.
3. Build for `linux/amd64`, **tag** the image with the repository URI, and **push** it.

**Hints:**
- A repository URI looks like `<account-id>.dkr.ecr.<region>.amazonaws.com/simventory`.
- `aws ecr get-login-password` prints a temporary password. Pipe it into `docker login`. The login lasts 12 hours.
- `docker tag <local-image> <uri>:<tag>` adds a second name to an image. `docker push <uri>:<tag>` uploads it.
- Use a version tag as well as `latest` (e.g. `v1`). Then you always know exactly what's deployed.

**Check it works:** In the ECR console, the `simventory` repository shows your image with tags `v1` and `latest`.

<details>
<summary>Reference solution</summary>

```powershell
$REGION = "us-east-1"
$ACCOUNT = (aws sts get-caller-identity --query Account --output text)
$REPO = "$ACCOUNT.dkr.ecr.$REGION.amazonaws.com/simventory"

aws ecr create-repository --repository-name simventory --region $REGION
aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin "$ACCOUNT.dkr.ecr.$REGION.amazonaws.com"

docker build --platform linux/amd64 -t simventory:latest .
docker tag simventory:latest "${REPO}:v1"
docker tag simventory:latest "${REPO}:latest"
docker push "${REPO}:v1"
docker push "${REPO}:latest"
```

Git Bash / macOS / Linux: use `REGION=us-east-1`, `ACCOUNT=$(aws sts ...)` and `"$REPO:v1"`.

**Updating later:** rebuild, tag `v2`, push, then in ECS choose your service → *Update* → *Force new deployment* (or create a new task definition revision that uses `:v2`).
</details>

---

## Lesson 7: Security groups

**Why:** A **security group** is a firewall around an AWS resource. The safest design is a chain: only the internet can reach the load balancer, only the load balancer can reach the app, and only the app can reach the database. The database is never exposed to the internet.

```
internet ──80──▶ [ALB: simventory-alb-sg] ──3000──▶ [app: simventory-app-sg] ──5432──▶ [RDS: simventory-db-sg]
```

**Your task:** In **EC2 → Security Groups → Create security group**, in your **default VPC**, create three groups:

| Name | Inbound rule | Source |
|---|---|---|
| `simventory-alb-sg` | HTTP, TCP **80** | `0.0.0.0/0` (anywhere) |
| `simventory-app-sg` | Custom TCP **3000** | the security group `simventory-alb-sg` |
| `simventory-db-sg` | PostgreSQL, TCP **5432** | the security group `simventory-app-sg` |

Leave the outbound rules at the default (all traffic allowed).

> ⚠ **Don't restrict the ALB's outbound rules by accident.** The load balancer opens connections *to* your tasks on port 3000. If `simventory-alb-sg` only allows outbound port 80, every health check fails with **"Request timed out"** and ECS keeps replacing the task.

**Optional: tighter outbound rules.** "All traffic out" is fine for this project. If you'd rather allow only what's needed, replace the default outbound rule with these:

| Group | Outbound rule | Destination | Why |
|---|---|---|---|
| `simventory-alb-sg` | Custom TCP **3000** | the security group `simventory-app-sg` | health checks and requests to the tasks |
| `simventory-app-sg` | PostgreSQL, TCP **5432** | the security group `simventory-db-sg` | the database |
| `simventory-app-sg` | HTTPS, TCP **443** | `0.0.0.0/0` | pulling the image from ECR, reading Secrets Manager, sending logs to CloudWatch |
| `simventory-db-sg` | none needed | | security groups allow replies automatically |

Forget the ALB's 3000 rule and you get "Request timed out". Forget the app's 443 rule and tasks fail to start with `ResourceInitializationError`.

> **Security groups can't be renamed.** If you named one wrong, create a new group with the right name and the same rules, add it everywhere the old one is referenced (the ALB's outbound rule, the database's inbound rule), switch the ECS service to it (Update service → Networking), and delete the old group once nothing uses it.

**Hints:**
- For "Source", start typing `sg-` or the group's name and pick it from the list. Referencing a **group** instead of an IP address means "any resource in that group", and Fargate tasks get new IP addresses every time they start.
- Create them in the order above, since each one references the previous.

**Check it works:** each group shows exactly one inbound rule, and the db and app groups reference another group, not an IP range.

---

## Lesson 8: Create the database on Amazon RDS

**Your task:** **RDS → Create database**:

| Setting | Value | Why |
|---|---|---|
| Creation method | Standard create | to see every option |
| Engine | PostgreSQL, version **16.x** | matches your local `postgres:16` |
| Template | **Free tier** (or Sandbox/Dev-Test) | cheapest |
| Availability | **Single-AZ** | Multi-AZ doubles the cost |
| DB instance identifier | `simventory-db` | |
| Master username | `simventory` | |
| Master password | a strong password, **letters and numbers only** | symbols like `@ / : ?` break the URL format of `DATABASE_URL` unless you URL-encode them |
| Instance class | `db.t4g.micro` (or `db.t3.micro`) | smallest |
| Storage | 20 GiB gp3, **storage autoscaling off** | |
| VPC | Default VPC | same as your Fargate tasks |
| Public access | **No** | only things inside AWS can reach it |
| VPC security group | choose existing → **`simventory-db-sg`** (remove `default`) | Lesson 7 |
| Additional configuration → **Initial database name** | **`simventory`** | ⚠ easy to miss. Without it, only a database named `postgres` exists. |
| Performance Insights / Enhanced monitoring | off | saves money |

Creating it takes about 5–10 minutes. Then open the database and copy the **Endpoint** (something like `simventory-db.abc123xyz.us-east-1.rds.amazonaws.com`).

Your production connection string:

```
postgres://simventory:<password>@<endpoint>:5432/simventory?sslmode=require
```

**Check it works:** the status is "Available", and the database's **Configuration** tab shows **DB name `simventory`**. If it shows `-`, you skipped the initial database name: see [Lesson 11](#forgot-the-initial-database-name) for how to create it without recreating RDS. You can't connect from your PC, and that's correct: Public access is off and the security group only allows the app. You'll test the connection from Fargate in Lesson 11.

---

## Lesson 9: Store secrets and write the task definition

**Why:** A **task definition** is ECS's version of your Compose service: which image, how much CPU and memory, which port, which env vars, where logs go. Secrets (`DATABASE_URL` contains the DB password) shouldn't be typed into it in plain text. **AWS Secrets Manager** stores them, and ECS injects them as env vars when the container starts.

### 9a. Create the secret

**Secrets Manager → Store a new secret → Other type of secret**. Add two key/value pairs:

| Key | Value |
|---|---|
| `DATABASE_URL` | your RDS connection string from Lesson 8 |
| `SESSION_PASSWORD` | a new 64-character random string (the `node -e` command from Lesson 2) |

Name it `simventory/app`. After saving, copy its **ARN**: `arn:aws:secretsmanager:<region>:<account>:secret:simventory/app-AbC123`.

### 9b. Let ECS read the secret

ECS pulls your image and reads secrets using a role called **`ecsTaskExecutionRole`**. If it doesn't exist, the ECS console creates it the first time you make a task definition. Its default policy can pull from ECR and write logs, but it **can't read Secrets Manager**. Add that:

**IAM → Roles → ecsTaskExecutionRole → Add permissions → Create inline policy → JSON:**

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "secretsmanager:GetSecretValue",
      "Resource": "arn:aws:secretsmanager:<region>:<account>:secret:simventory/app-*"
    }
  ]
}
```

### 9c. Create the task definition

**ECS → Task definitions → Create new task definition**:

| Setting | Value |
|---|---|
| Family | `simventory` |
| Launch type | AWS Fargate |
| OS / architecture | Linux / X86_64 |
| CPU / Memory | **0.25 vCPU / 0.5 GB** (raise to 0.5 / 1 GB if it runs out of memory) |
| Task execution role | `ecsTaskExecutionRole` |
| Container name | **`app`** |
| Image URI | `<account>.dkr.ecr.<region>.amazonaws.com/simventory:v1` |
| Port mapping | **3000**, TCP, app protocol HTTP |
| Environment variables, as values | **`HOSTNAME` = `0.0.0.0`** ⚠; `COOKIE_SECURE` = `false`; optionally `TZ` = e.g. `America/New_York` |
| Environment variables, as **ValueFrom** | `DATABASE_URL` = `<secret-arn>:DATABASE_URL::` and `SESSION_PASSWORD` = `<secret-arn>:SESSION_PASSWORD::` |
| Logging | "Use log collection" on (Amazon CloudWatch) |
| Health check (optional) | see below; start period **30** seconds |

The `:KEY::` suffix on the ARN picks one key out of the JSON secret.

> **Why `HOSTNAME` again?** The Dockerfile already sets `HOSTNAME=0.0.0.0`, but Fargate replaces it with the task's own hostname (e.g. `ip-172-31-40-74.ec2.internal`) when the container starts. Next's server then listens only on that address, not on `127.0.0.1`, so the container health check below fails and ECS keeps replacing the task. Values in the task definition win over the platform's, so setting it here fixes it. You can spot the problem in the logs: the startup line says `Local: http://ip-172-31-…:3000` instead of `http://0.0.0.0:3000`.

**Health check command.** In the console, the command field takes two comma-separated parts. Type exactly this:

```
CMD-SHELL, wget -qO- http://127.0.0.1:3000/api/health || exit 1
```

Two things to watch for:
- `-qO-` has a capital letter **O**, not a zero.
- Use plain `||`. If you've copied it from a web page or a markdown table that shows `\|\|`, delete the backslashes. Otherwise `wget` receives them as arguments, and the check never passes.

**Check it works:** the task definition shows as `simventory:1`, and under the container you see two secrets and your port.

<details>
<summary>Reference solution: the same thing as JSON (for <code>aws ecs register-task-definition</code>)</summary>

Replace `<region>`, `<account>` and the secret ARN suffix, save as `task-def.json`, then run `aws ecs register-task-definition --cli-input-json file://task-def.json`. The log group must already exist: `aws logs create-log-group --log-group-name /ecs/simventory`.

```json
{
  "family": "simventory",
  "requiresCompatibilities": ["FARGATE"],
  "networkMode": "awsvpc",
  "cpu": "256",
  "memory": "512",
  "runtimePlatform": { "operatingSystemFamily": "LINUX", "cpuArchitecture": "X86_64" },
  "executionRoleArn": "arn:aws:iam::<account>:role/ecsTaskExecutionRole",
  "containerDefinitions": [
    {
      "name": "app",
      "image": "<account>.dkr.ecr.<region>.amazonaws.com/simventory:v1",
      "essential": true,
      "portMappings": [{ "containerPort": 3000, "protocol": "tcp", "appProtocol": "http" }],
      "environment": [
        { "name": "HOSTNAME", "value": "0.0.0.0" },
        { "name": "COOKIE_SECURE", "value": "false" }
      ],
      "secrets": [
        { "name": "DATABASE_URL", "valueFrom": "arn:aws:secretsmanager:<region>:<account>:secret:simventory/app-AbC123:DATABASE_URL::" },
        { "name": "SESSION_PASSWORD", "valueFrom": "arn:aws:secretsmanager:<region>:<account>:secret:simventory/app-AbC123:SESSION_PASSWORD::" }
      ],
      "healthCheck": {
        "command": ["CMD-SHELL", "wget -qO- http://127.0.0.1:3000/api/health || exit 1"],
        "interval": 30, "timeout": 5, "retries": 3, "startPeriod": 30
      },
      "logConfiguration": {
        "logDriver": "awslogs",
        "options": {
          "awslogs-group": "/ecs/simventory",
          "awslogs-region": "<region>",
          "awslogs-stream-prefix": "app"
        }
      }
    }
  ]
}
```
</details>

---

## Lesson 10: Load balancer and ECS service

**Why:**
- A **service** keeps your task running: if the container crashes, ECS starts a new one.
- An **Application Load Balancer (ALB)** gives you one stable URL. It forwards requests to whichever task is currently healthy, which matters because Fargate tasks change IP address every time they're replaced.
- The ALB decides "healthy" by calling `/api/health`.

### 10a. Target group

**EC2 → Target groups → Create target group**:
- Target type: **IP addresses** (required for Fargate)
- Name: `simventory-tg`
- Protocol / port: HTTP / **3000**
- VPC: default
- Health check path: **`/api/health`**
- On the "Register targets" page, **don't add any**. ECS registers tasks for you. Click Create.

### 10b. Load balancer

**EC2 → Load balancers → Create → Application Load Balancer**:
- Name `simventory-alb`, scheme **Internet-facing**, IPv4
- VPC: default; select **at least two** availability zones/subnets
- Security group: **`simventory-alb-sg`** only (remove `default`)
- Listener: HTTP : 80 → forward to **`simventory-tg`**

### 10c. Cluster and service

1. **ECS → Clusters → Create cluster**: name `simventory`, infrastructure **AWS Fargate** only.
2. Open the cluster → **Services → Create**:

| Setting | Value |
|---|---|
| Compute options | Launch type → FARGATE |
| Task definition | `simventory`, latest revision |
| Service name | `simventory-service` |
| Desired tasks | 1 |
| Networking → VPC / subnets | default VPC, **exactly the same subnets as the ALB** ⚠ (a task in an Availability Zone the ALB doesn't use never receives traffic) |
| Security group | **`simventory-app-sg`** only |
| **Public IP** | **Turned on** ⚠ |
| Load balancing | Application Load Balancer → **Use an existing load balancer** → `simventory-alb`; listener 80; **existing target group** `simventory-tg`; container `app 3000:3000` |
| Health check grace period | **60** seconds (gives a new task time to start before failed health checks count against it) |

> **Why Public IP must be on:** in the default VPC, a task with no public IP can't reach the internet, so it can't pull your image from ECR or read Secrets Manager. It fails with `CannotPullContainerError` or `ResourceInitializationError`. The security group still blocks all inbound traffic except from the ALB, so a public IP doesn't expose the app. (Production setups use private subnets with a NAT gateway or VPC endpoints instead. That costs more.)

**Check it works:**
- The service shows **1/1 tasks running**.
- **EC2 → Target groups → simventory-tg → Targets** shows one target that is **healthy** (this takes a minute or two).
- Copy the ALB's **DNS name** (e.g. `simventory-alb-123456.us-east-1.elb.amazonaws.com`), open `http://<dns-name>/api/health`, and you should see `{"status":"ok","database":"up"}`.

The login page loads, but logging in won't work yet. The database is empty, so there are no tables. Next lesson.

---

## Lesson 11: Run migrations and the seed on Fargate

**Why:** The RDS database is private, so you can't run `npm run db:migrate` from your PC. Instead, run a **one-off task** from the *same image* with a different command, the same idea as `docker compose run --rm app node scripts/migrate.mjs` in Lesson 4.

**Your task:** **ECS → Clusters → simventory → Tasks → Run new task**:
- Launch type FARGATE, task definition `simventory`
- Networking: same VPC/subnets, security group **`simventory-app-sg`**, **Public IP on**
- **Container overrides → app → Command override:** `node,scripts/migrate.mjs`
- Create, then wait for the task to stop. Open it → **Logs**. You should see `Migrations complete.`

If the logs say `database "simventory" does not exist`, see [Forgot the initial database name?](#forgot-the-initial-database-name) below.

Then run the seed, **with your own passwords**. Your app is on the public internet, so don't keep the demo passwords (`manager123`, `staff123`):
- **Environment overrides:** `SEED_MANAGER_PASSWORD` and `SEED_STAFF_PASSWORD`, set to passwords you choose. Write them down first.
- **Command override:** `sh,-c,set -o pipefail; node scripts/seed.mjs | grep -v '@simventory.local'`

The seed prints the logins it created, passwords included. The `grep -v` filters those lines out so your passwords don't end up in CloudWatch Logs. Look for `Seed complete`. The seed only runs on an empty database, so running it twice is harmless.

> The overrides stay visible in the ECS console on that stopped task until ECS stops showing it (normally within about an hour). You can also log in afterwards and change the passwords or create new users.

### Forgot the initial database name?

If you left **Initial database name** empty in Lesson 8, RDS only has a database called `postgres`. You don't have to recreate RDS. Run one more one-off task, from your own image, that connects to `postgres` and creates `simventory`.

The command contains commas, and the console's command override splits at every comma, so use the CLI. Save this as `create-db.json`:

```json
{
  "containerOverrides": [{
    "name": "app",
    "command": ["node", "-e", "import('postgres').then(async ({default: postgres}) => { const u = new URL(process.env.DATABASE_URL); u.pathname = '/postgres'; const sql = postgres(u.href, {max: 1}); try { await sql.unsafe('create database simventory'); console.log('DB_CREATED'); } catch (e) { console.log('DB_ERROR', e.message); process.exitCode = 1; } finally { await sql.end(); } })"]
  }]
}
```

Run it with the `run-task` command from the reference solution below, using `--overrides file://create-db.json`. Look for `DB_CREATED` in the task's logs (`DB_ERROR ... already exists` is fine too), then run the migrations again.

**Check it works:** `http://<alb-dns-name>` → log in → you see the dashboard with demo data. **Turn your PC off, and it still works from your phone.** 🎉

<details>
<summary>Reference solution: the same with the CLI</summary>

```powershell
$SUBNETS = "subnet-aaa,subnet-bbb"           # the subnets you used for the service
$SG = "sg-xxxx"                               # simventory-app-sg
$NET = "awsvpcConfiguration={subnets=[$SUBNETS],securityGroups=[$SG],assignPublicIp=ENABLED}"

aws ecs run-task --cluster simventory --launch-type FARGATE --task-definition simventory --network-configuration $NET --overrides '{\"containerOverrides\":[{\"name\":\"app\",\"command\":[\"node\",\"scripts/migrate.mjs\"]}]}'
```

(PowerShell needs the inner quotes escaped as shown. In Git Bash use `'{"containerOverrides":[{"name":"app","command":["node","scripts/migrate.mjs"]}]}'`.)
</details>

**Deploying a new version later:** change the code → `docker build` → tag `v2` → push → new task definition revision with `:v2` (or keep `:latest` and **Force new deployment**). If the new version includes a schema change (a new file in `drizzle/`), run the migrate task again **before** deploying.

---

## Lesson 12: Costs, cleanup and troubleshooting

### Set a budget alert

**Billing → Budgets → Create budget → Use a template → Monthly cost budget**, amount e.g. **$10**, with your email. AWS emails you when you approach it. Do this before Lesson 6.

### Rough costs (check the current AWS pricing pages; new accounts usually get free-tier credits)

| Resource | Approx. |
|---|---|
| Fargate, 0.25 vCPU / 0.5 GB, 24/7 | ~$9 / month |
| RDS db.t4g.micro single-AZ + 20 GB | ~$13 / month (free-tier eligible on some accounts) |
| Application Load Balancer | ~$16+ / month |
| Public IPv4 addresses (task + ALB) | ~$3.60 / month each |
| Secrets Manager | $0.40 / month per secret |
| ECR storage, CloudWatch logs | cents |

### Tear down after grading (in this order)

1. **ECS:** service → set desired tasks to 0 → **Delete service**. Then delete the **cluster**.
2. **EC2:** delete the **load balancer**, then the **target group**.
3. **RDS:** delete `simventory-db` (untick "final snapshot" unless you want to keep the data, and tick the acknowledgement).
4. **ECR:** delete the `simventory` repository.
5. **Secrets Manager:** delete `simventory/app`. There's a minimum 7-day waiting period. For immediate deletion: `aws secretsmanager delete-secret --secret-id simventory/app --force-delete-without-recovery`.
6. **CloudWatch → Log groups:** delete `/ecs/simventory`.
7. **EC2 → Security groups:** delete the three `simventory-*` groups (they're free, but tidy up). Delete in reverse order: db, app, alb.

Locally: `docker compose down -v` and `docker image prune`.

### Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `ECONNREFUSED 127.0.0.1:5432` from a container | `localhost` inside a container is the container itself | Use the DB container/service name on a shared network ([Lesson 3](#lesson-3-write-the-apps-dockerfile)) |
| `COPY failed: ... public: not found` | The build context has no `public/` folder | It exists in the repo (`public/robots.txt`). Check `.dockerignore` isn't excluding it. |
| Build fails at `npm ci` with a lockfile error | `package-lock.json` is out of date or missing from the context | Run `npm install` locally, commit the lockfile, and make sure `.dockerignore` doesn't exclude it |
| Login does nothing / redirects back to login | Secure cookie over plain HTTP | `COOKIE_SECURE=false` unless you serve HTTPS |
| Logs say `SESSION_PASSWORD must be set...` | Env var missing or shorter than 32 characters | Check the task definition's secrets / your `.env` |
| ECS task: `CannotPullContainerError` / `ResourceInitializationError` | Task can't reach ECR / Secrets Manager | Public IP **on**; the execution role has the secrets policy; the image URI and region are correct |
| Task stops with `exec format error` | Image built for arm64 (Apple Silicon) | `docker build --platform linux/amd64 ...` |
| Target **unhealthy** with reason **"Request timed out"**; no requests appear in the task's logs | The ALB can't open a connection to the task | `simventory-alb-sg` outbound must allow TCP 3000 to the app's security group (the default "all traffic" does), and `simventory-app-sg` must allow 3000 **from** `simventory-alb-sg` ([Lesson 7](#lesson-7-security-groups)) |
| Target shows **unused**: "Target is in an Availability Zone that is not enabled for the load balancer"; the task is stopped for failing ELB health checks even though its container is healthy | The service has a subnet the ALB doesn't | Set the service's subnets to exactly the ALB's subnets (EC2 → Load balancers → Network mapping), or add that zone to the ALB. It can work for a while and then fail, depending on which subnet a new task happens to land in. |
| Target **unhealthy**, health checks fail with a status code | Wrong port or path, or the app can't reach the DB | Target group: HTTP 3000, path `/api/health`. A 503 means the app is up but the database isn't reachable: check the task's logs. |
| Stopped reason: **"Task failed container health checks"** | The app isn't listening on `127.0.0.1`, or the health check command is mistyped | Add `HOSTNAME` = `0.0.0.0` to the task definition (logs show `Local: http://ip-172-31-…` when it's missing). Check the command reads `wget -qO- … \|\| exit 1` with a capital O and no backslashes ([Lesson 9](#9c-create-the-task-definition)). |
| Locally: `The server does not support SSL connections` | `?sslmode=require` on the local `DATABASE_URL` | Remove it. Only the RDS URL needs it. |
| `/api/health` returns 503 / logs show `timeout` connecting to RDS | Security group chain broken | `simventory-db-sg` must allow 5432 **from `simventory-app-sg`**, and the RDS instance must use `simventory-db-sg` |
| `no pg_hba.conf entry ... no encryption` | RDS requires SSL | Add `?sslmode=require` to `DATABASE_URL` |
| `database "simventory" does not exist` | Initial database name not set in RDS | Create it with a one-off task ([Lesson 11](#forgot-the-initial-database-name)), or change the URL to use `/postgres` |
| `password authentication failed` | Special characters in the password break the URL | URL-encode them (e.g. `@` → `%40`), or use a letters-and-digits password |
| Login works but pages error with `relation "users" does not exist` | Migrations haven't run on this database | [Lesson 11](#lesson-11-run-migrations-and-the-seed-on-fargate) |
| Times shown are a few hours off | Containers run in UTC | Set the `TZ` env var, e.g. `America/New_York` |
| 502 Bad Gateway from the ALB right after deploying | Task still starting | Wait a minute. Check the target group health and the task logs. |

**Where to look first:** ECS → cluster → Tasks → (task) → **Logs** tab. Stopped tasks show a **"Stopped reason"** at the top, which is usually the answer.
