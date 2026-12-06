# A CI/CD pipeline for Simventory with GitHub Actions

This guide teaches you to build a pipeline in **GitHub Actions** that runs on every push to `main`. It checks the code, builds the container image, tests that image, and deploys it to **ECS Fargate**: the same steps `deploy.ps1` does, but nobody has to run them. You write the files and set up AWS yourself. Each lesson has:

- **Why**: the idea behind the step
- **Your task**: what to build or run
- **Hints**: nudges, not answers
- **Check it works**: how you know you're done
- **Reference solution**: collapsed. Try first, then peek if you're stuck.

When you're finished, shipping a change means `git push`. A few minutes later it's live, or the pipeline tells you exactly why it isn't. Database migrations only run after you've read the SQL and approved it.

```
                         GitHub (your repository)                                  AWS (your account)
  git push ──▶ test ───────────────▶ check-migrations ─────────────▶ deploy ─────────────────────────────
               lint, typecheck        which commit is live?          push image to ECR (:<commit hash>)
               build the image        new files in drizzle/?         new task definition revision
               smoke-test it          ├─ none: go ahead              run the migrations (if any)
               save it                └─ some: stop and wait         update the ECS service, wait
                                         for your approval           check /api/health
```

**Commands are shown for PowerShell on Windows**, as in the other guides. The workflow itself runs on GitHub's Linux machines, so everything inside it is **bash**.

---

## Contents

- [Before you start](#before-you-start)
- [Lesson 1: CI/CD in 10 minutes](#lesson-1-cicd-in-10-minutes)
- [Lesson 2: Your first workflow: lint and typecheck](#lesson-2-your-first-workflow-lint-and-typecheck)
- [Lesson 3: Build and smoke-test the image](#lesson-3-build-and-smoke-test-the-image)
- [Lesson 4: Ship what you tested](#lesson-4-ship-what-you-tested)
- [Lesson 5: Let GitHub into AWS without keys](#lesson-5-let-github-into-aws-without-keys)
- [Lesson 6: Push the image to ECR](#lesson-6-push-the-image-to-ecr)
- [Lesson 7: Migrate, then deploy](#lesson-7-migrate-then-deploy)
- [Lesson 8: Approve schema changes before they run](#lesson-8-approve-schema-changes-before-they-run)
- [Lesson 9: Safety nets](#lesson-9-safety-nets)
- [Lesson 10 (stretch): Deploy the Lambda functions too](#lesson-10-stretch-deploy-the-lambda-functions-too)
- [Lesson 11: Costs, cleanup and troubleshooting](#lesson-11-costs-cleanup-and-troubleshooting)

---

## Before you start

You need:

- The AWS side of [CONTAINERIZE.md](CONTAINERIZE.md) working, through **Lesson 11**: the ECR repository, RDS, the `simventory` task definition, and the `simventory-service` behind the load balancer.
- `deploy.ps1` has deployed successfully at least once. The pipeline does what that script does, so if the script works, the AWS side is right.
- The project in a **GitHub repository** that you can push to. This guide assumes a **private** repository on the **Free** plan; where a paid plan changes things, there's a note.
- The **GitHub CLI** (<https://cli.github.com/>), logged in with `gh auth login`. It's optional (everything can be done in the browser), but the reference solutions use it.

Check:

```powershell
git remote -v                        # points at github.com/<github-user>/simventory
gh repo view --json name,visibility  # your repository, PRIVATE
aws sts get-caller-identity          # your account number
```

> **Cost.** On the Free plan, a private repository gets **2,000 Actions minutes a month**. One run of this pipeline takes about 5–8 minutes, so that's a couple of hundred deploys. Public repositories don't pay for minutes at all. On the AWS side the pipeline adds almost nothing: storing images in ECR and a one-minute Fargate task when migrations run. [Lesson 11](#rough-costs) has the details.

---

## Lesson 1: CI/CD in 10 minutes

**Why:** Every deploy so far has depended on someone remembering the steps: commit first, pick a new tag, pass `-migrate` when there's a schema change, and don't deploy code that doesn't build. A pipeline writes those steps down once and runs them the same way every time.

- **CI (continuous integration):** every change is checked automatically: lint, typecheck, build, test. Broken code is caught minutes after it's pushed, not when someone tries to deploy it.
- **CD (continuous deployment):** every change that passes the checks is deployed automatically.

Key words:

| Term | Meaning | Simventory example |
|---|---|---|
| **Workflow** | A YAML file in `.github/workflows/` that describes an automated process | `deploy.yml` |
| **Trigger** (`on:`) | What starts the workflow | a push to `main`, a pull request, or a click on "Run workflow" |
| **Job** | A group of steps that runs on one fresh machine. Jobs run in parallel unless one `needs` another. | `test`, `check-migrations`, `deploy` |
| **Step** | One command (`run:`) or one action (`uses:`) inside a job | `npm run lint` |
| **Runner** | The machine that runs a job. GitHub's are fresh Ubuntu VMs, thrown away afterwards. | `runs-on: ubuntu-latest` |
| **Action** | A reusable step someone published, referenced as `owner/name@version` | `actions/checkout@v7` checks out your code |
| **Artifact** | A file a job uploads so a later job (or you) can download it | the tested Docker image |
| **Variable** / **Secret** | Settings stored in the repository, read as `${{ vars.NAME }}` / `${{ secrets.NAME }}`. Secrets are encrypted and hidden in logs. | `vars.AWS_REGION`. This pipeline needs **no secrets** at all ([Lesson 5](#lesson-5-let-github-into-aws-without-keys)). |
| **OIDC** | GitHub proves to AWS which repository and branch a job is running for. AWS hands back temporary credentials. | No AWS access keys stored anywhere |
| **Environment** | A named deployment target with its own rules, such as required reviewers | Not used here: on the Free plan, private repositories can't use them. [Lesson 8](#lesson-8-approve-schema-changes-before-they-run) uses a different approval method. |

**What changes compared with `deploy.ps1`:**

| | `deploy.ps1` | The pipeline |
|---|---|---|
| Runs on | your PC, with Docker Desktop | a fresh GitHub runner, every time |
| Started by | you | `git push` to `main` |
| Checks before deploying | none | lint, typecheck, build and a smoke test of the image |
| Image tag | the one you type (`v4`) | the commit hash, so every deploy traces back to its code |
| AWS credentials | your IAM user's access key | temporary credentials through OIDC, limited to deploying |
| Migrations | only if you remember `-migrate` | whenever there are new ones, after you approve them |
| Record | your terminal's scrollback | every run's log and summary, kept on GitHub |

`deploy.ps1` stays useful: for rollbacks ([Lesson 9](#roll-back)), and for deploying by hand if GitHub is down.

**Your task:** open your repository on GitHub and click the **Actions** tab. It's empty for now. That's where every run will show up.

---

## Lesson 2: Your first workflow: lint and typecheck

**Why:** Start with the cheapest checks. `npm run lint` and `npm run typecheck` take seconds on your PC, but they're easy to forget before a push. In a workflow they always run.

**Your task:** create **`.github/workflows/deploy.yml`** with:

1. A `name:` for the workflow.
2. Triggers: `push` to the **`main`** branch, every `pull_request`, and `workflow_dispatch` (adds a **Run workflow** button in the Actions tab).
3. A top-level `permissions:` block that gives the workflow only `contents: read`. Jobs get no more than they need; the ones that talk to AWS will ask for more in [Lesson 5](#lesson-5-let-github-into-aws-without-keys).
4. One job, **`test`**, on `ubuntu-latest`, with these steps:
   - check out the code
   - set up Node.js **22** with npm caching
   - `npm ci`
   - `npm run lint`
   - `npm run typecheck`

Commit it and push to `main`.

**Hints:**
- `actions/checkout@v7` checks out the code. `actions/setup-node@v7` installs Node; give it `node-version: 22` and `cache: npm` to reuse downloaded packages between runs.
- `npm ci`, not `npm install`: it installs exactly what `package-lock.json` says, the same as in the Dockerfile.
- YAML is picky about indentation: two spaces per level, never tabs. A single misplaced space gives "Invalid workflow file", and the Actions tab shows the line.
- Add `timeout-minutes: 20` to the job. The default is 6 hours, which would burn through your free minutes if something hangs.

**Check it works:**
- The **Actions** tab shows a run for your push. Click into it and open the `test` job to see each step's output.
- **It might fail at `npm run lint`, and that's the pipeline doing its job.** GitHub's runners are Linux and check out files with LF line endings. Biome then catches formatting that your Windows checkout hides behind CRLF line endings. Run `npm run format`, commit, push, and watch it go green. (To make your PC behave the same way, see the [line-endings note in the troubleshooting table](#troubleshooting).)
- Break something on purpose, for example `const x: number = "text";` in any `.ts` file, and push. The `typecheck` step fails with the same error you'd see locally, and GitHub emails you. Revert it.

<details>
<summary>Reference solution: .github/workflows/deploy.yml so far</summary>

```yaml
name: Build, test and deploy

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

# The default for every job: read the code, nothing else.
permissions:
  contents: read

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v7

      - uses: actions/setup-node@v7
        with:
          node-version: 22
          cache: npm

      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
```
</details>

---

## Lesson 3: Build and smoke-test the image

**Why:** Lint and typecheck look at the code. They can't tell you whether the **image** works: whether `docker build` succeeds, whether `node server.js` starts inside it, whether `scripts/migrate.mjs` can find its files in the standalone folder. A **smoke test** answers "does it basically work?" in about a minute, by running the image the way production does: start a database, migrate and seed it from inside the image, start the app, and ask it a few questions.

That's what you did by hand in [CONTAINERIZE.md, Lesson 3](CONTAINERIZE.md#lesson-3-write-the-apps-dockerfile). Now a script does it.

**Your task:**

1. Write **`.github/smoke-test.sh`**, a bash script that takes the image name as its only argument and:
   1. creates a Docker network, and starts `postgres:16-alpine` on it with user, password and database all `simventory`
   2. waits until Postgres accepts connections
   3. runs `node scripts/migrate.mjs`, then `node scripts/seed.mjs`, each in a throwaway container **from the image under test**
   4. starts the app container on the network, with `DATABASE_URL`, a random 64-character `SESSION_PASSWORD` and `COOKIE_SECURE=false`, and its port 3000 published on the runner
   5. checks three things:
      - `/api/health` answers with `"database":"up"`
      - `/login` returns HTTP **200**
      - `/dashboard`, without a login, **redirects to `/login`** (that's `proxy.ts` working)
   6. on failure, prints the app's logs and exits with an error. **Always** removes its containers and network, pass or fail.
2. Add steps to the `test` job, after typecheck:
   - set up Docker Buildx
   - build the image for `linux/amd64`, tagged `simventory:ci`, **loaded** into the runner's Docker so the next step can run it
   - run `bash .github/smoke-test.sh simventory:ci`

**Hints:**
- Start the script with `set -euo pipefail`: stop on any failed command, on unset variables, and on failures inside pipes.
- `trap cleanup EXIT` runs a function however the script ends. Call `cleanup` once at the start, too, in case an interrupted run left containers behind.
- Wait for Postgres with `docker exec <db> pg_isready -h 127.0.0.1 ...` in a loop. The `-h 127.0.0.1` matters: on first start the image runs a temporary server that only listens on a local socket, and asking over TCP waits for the real one.
- The app takes a few seconds to start. Loop on `curl -fsS http://localhost:$PORT/api/health` until it answers, with a time limit.
- `curl -s -o /dev/null -w '%{http_code} %{redirect_url}'` prints just the status code and where a redirect points.
- `openssl rand -hex 32` makes a 64-character secret.
- `seed.mjs` prints the demo logins and passwords. They're only the demo ones here, but pipe it through `grep -v '@simventory.local'` anyway so they stay out of the logs. It's a good habit.
- Publish the app on a port other than 3000 (e.g. 3100), so the script also runs on your PC while `npm run dev` is running.
- For the build, `docker/setup-buildx-action@v4` plus `docker/build-push-action@v7` with `context: .`, `load: true` and `push: false` (the default). Add `cache-from: type=gha` and `cache-to: type=gha,mode=max`: Docker's layer cache, stored in GitHub's cache between runs. When only a `.tsx` file changed, `npm ci` in the Dockerfile is reused, just like on your PC.
- You can run the script on your PC in **Git Bash**: `docker build -t simventory:ci .` then `bash .github/smoke-test.sh simventory:ci`. Much quicker than pushing to find out.

**Check it works:**
- Locally in Git Bash, the script ends with `Smoke test passed.` and `docker ps -a` shows no leftover containers.
- The `test` job on GitHub shows `/api/health: {"status":"ok","database":"up"}`, `/login: HTTP 200` and `/dashboard without a login: 307 http://localhost:3100/login`.
- **See it fail:** on a branch, break the health check (e.g. change `select 1` to `select nonsense` in `app/api/health/route.ts`) and open a pull request. The PR shows a red ❌ from the `test` job, and the log ends with the app's error. Close the PR without merging.

<details>
<summary>Reference solution: .github/smoke-test.sh</summary>

```bash
#!/usr/bin/env bash
# Smoke test for a built Simventory image: does it start, migrate, seed and serve?
#
#   bash .github/smoke-test.sh simventory:ci
#
# Runs Postgres and the app on a private Docker network (CONTAINERIZE.md, Lesson 3)
# and cleans up after itself, whether the test passes or fails.
set -euo pipefail

IMAGE="${1:?usage: smoke-test.sh <image>}"
PORT="${SMOKE_PORT:-3100}"
NET=simventory-smoke
DB=simventory-smoke-db
APP=simventory-smoke-app
DB_URL="postgres://simventory:simventory@$DB:5432/simventory"

cleanup() {
  docker rm -f "$APP" "$DB" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
fail() {
  echo "::error::Smoke test failed: $1"
  echo "----- app logs -----"
  docker logs "$APP" 2>&1 | tail -n 50 || true
  exit 1
}
trap cleanup EXIT
cleanup # leftovers from an interrupted run

echo "==> Starting Postgres"
docker network create "$NET" >/dev/null
docker run -d --name "$DB" --network "$NET" \
  -e POSTGRES_USER=simventory -e POSTGRES_PASSWORD=simventory -e POSTGRES_DB=simventory \
  postgres:16-alpine >/dev/null
# -h 127.0.0.1: during first start the image runs a temporary server on a socket
# only, so asking over TCP waits for the real one.
for _ in $(seq 1 30); do
  docker exec "$DB" pg_isready -h 127.0.0.1 -U simventory -d simventory >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$DB" pg_isready -h 127.0.0.1 -U simventory -d simventory >/dev/null || fail "Postgres didn't start"

echo "==> Running the migrations and the seed inside the image"
docker run --rm --network "$NET" -e DATABASE_URL="$DB_URL" "$IMAGE" node scripts/migrate.mjs
docker run --rm --network "$NET" -e DATABASE_URL="$DB_URL" "$IMAGE" node scripts/seed.mjs | grep -v '@simventory.local'

echo "==> Starting the app"
docker run -d --name "$APP" --network "$NET" -p "$PORT:3000" \
  -e DATABASE_URL="$DB_URL" -e SESSION_PASSWORD="$(openssl rand -hex 32)" -e COOKIE_SECURE=false \
  "$IMAGE" >/dev/null

BODY=""
for _ in $(seq 1 30); do
  BODY=$(curl -fsS "http://localhost:$PORT/api/health" 2>/dev/null) && break
  sleep 2
done
echo "    /api/health: ${BODY:-no answer}"
[[ "$BODY" == *'"database":"up"'* ]] || fail "/api/health never reported the database as up"

STATUS=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/login")
echo "    /login: HTTP $STATUS"
[[ "$STATUS" == 200 ]] || fail "/login returned HTTP $STATUS"

REDIRECT=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "http://localhost:$PORT/dashboard")
echo "    /dashboard without a login: $REDIRECT"
[[ "$REDIRECT" == 30?' '*/login ]] || fail "/dashboard should redirect to /login when logged out"

echo "Smoke test passed."
```

`::error::` at the start of a line is a **workflow command**: GitHub shows the message as a red annotation on the run's page, so you don't have to dig through the log.
</details>

<details>
<summary>Reference solution: the new steps in the test job</summary>

```yaml
      - uses: docker/setup-buildx-action@v4

      - name: Build the image
        uses: docker/build-push-action@v7
        with:
          context: .
          platforms: linux/amd64
          tags: simventory:ci
          load: true
          cache-from: type=gha
          cache-to: type=gha,mode=max

      - name: Smoke test
        run: bash .github/smoke-test.sh simventory:ci
```
</details>

---

## Lesson 4: Ship what you tested

**Why:** The deploy job will run on a **different, fresh runner**. It could build the image again, but then you'd deploy an image that was never tested: a base image could have been updated in the meantime, or an npm package could resolve differently. Instead, the `test` job saves the exact image it tested as an **artifact**, and the deploy job downloads it. What passed the smoke test is what goes live.

**Your task:** add two steps to the end of the `test` job:

1. Save the image to a compressed file: `docker save simventory:ci | gzip > image.tar.gz`.
2. Upload it as an artifact named `image`.

Both only on pushes and manual runs, **not on pull requests**: a PR is never deployed, so there's nothing to hand on.

**Hints:**
- `actions/upload-artifact@v7`. Set `retention-days: 1`: only the deploy job a few minutes later needs it, and the Free plan includes 500 MB of artifact storage. One image is about 75 MB.
- The file is already gzipped, so `compression-level: 0` saves the upload action from compressing it again.
- `if: github.event_name != 'pull_request'` on a step skips it for PRs.

**Check it works:** after a push to `main`, the run's summary page lists an artifact called `image`, about 75 MB. A pull request's run has none.

<details>
<summary>Reference solution</summary>

```yaml
      - name: Save the image
        if: github.event_name != 'pull_request'
        run: docker save simventory:ci | gzip > image.tar.gz

      - uses: actions/upload-artifact@v7
        if: github.event_name != 'pull_request'
        with:
          name: image
          path: image.tar.gz
          retention-days: 1 # only the deploy job needs it
          compression-level: 0 # already gzipped
```
</details>

---

## Lesson 5: Let GitHub into AWS without keys

**Why:** The deploy job needs to call AWS. The obvious way is to create an access key and paste it into a GitHub secret, but that key never expires. Anyone who gets hold of it, through a leaked log, a compromised action or a forgotten backup, can use it until someone notices.

**OIDC** (OpenID Connect) removes the key entirely:

1. When a job asks for it, GitHub issues a short-lived, signed **token** that says, in effect, "this is a workflow in repository X, running for branch `main`".
2. The job hands that token to AWS STS and asks to assume an IAM role.
3. AWS checks GitHub's signature and the role's **trust policy**: only tokens from *your* repository, for *your* `main` branch, are accepted.
4. AWS returns credentials that expire after an hour.

Nothing secret is stored in GitHub. A pull request, a fork or another branch can't assume the role, because its token says something else.

### 5a. Add GitHub as an identity provider in AWS

**IAM → Identity providers → Add provider:**

| Setting | Value |
|---|---|
| Provider type | **OpenID Connect** |
| Provider URL | `https://token.actions.githubusercontent.com` |
| Audience | `sts.amazonaws.com` |

You only do this once per AWS account.

### 5b. Work out your repository's "subject"

The token's **`sub`** (subject) claim says where the job is running. The trust policy compares against it. GitHub uses two formats:

| Repository created | `sub` for a push or manual run on `main` |
|---|---|
| **after 15 July 2026** (or opted in) | `repo:<github-user>@<owner-id>/simventory@<repo-id>:ref:refs/heads/main` |
| before 15 July 2026 | `repo:<github-user>/simventory:ref:refs/heads/main` |

The newer format includes numeric IDs, so if you ever deleted the repository and someone else created one with the same name, their tokens wouldn't match. Find your repository's creation date and IDs:

```powershell
gh api repos/<github-user>/simventory --jq '.created_at, .owner.id, .id'
```

### 5c. Create the deploy role

**IAM → Roles → Create role → Web identity**, then fill in:

| Setting | Value |
|---|---|
| Identity provider | `token.actions.githubusercontent.com` |
| Audience | `sts.amazonaws.com` |
| GitHub organization | your GitHub user name (required; for a personal account the "organization" is you) |
| GitHub repository | `simventory` |
| GitHub branch | `main` |

Skip adding permissions for now, name it **`simventory-github-deploy`**, and create it.

The wizard writes a trust policy from those fields, typically a `StringLike` match on the older `sub` format from 5b (`repo:<github-user>/simventory:ref:refs/heads/main`). A repository from after 15 July 2026 sends the newer format, which that pattern doesn't match. Open the role, go to **Trust relationships → Edit trust policy**, and replace it so it checks both the audience and your exact `sub`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "Federated": "arn:aws:iam::<account>:oidc-provider/token.actions.githubusercontent.com" },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:<github-user>@<owner-id>/simventory@<repo-id>:ref:refs/heads/main"
        }
      }
    }
  ]
}
```

(Use the older `sub` format from 5b if your repository is from before 15 July 2026.)

> ⚠ **Never leave out the `sub` condition**, and don't loosen it to something like `repo:*`. Without it, **any** GitHub repository in the world, including one an attacker creates, could assume your role and deploy to your account.

### 5d. Give the role exactly what the pipeline needs

**Add permissions → Create inline policy → JSON**, named `deploy-simventory`. Each statement matches one thing the pipeline does:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "EcrLogin",
      "Effect": "Allow",
      "Action": "ecr:GetAuthorizationToken",
      "Resource": "*"
    },
    {
      "Sid": "EcrPush",
      "Effect": "Allow",
      "Action": [
        "ecr:BatchCheckLayerAvailability",
        "ecr:InitiateLayerUpload",
        "ecr:UploadLayerPart",
        "ecr:CompleteLayerUpload",
        "ecr:PutImage",
        "ecr:BatchGetImage",
        "ecr:DescribeImages"
      ],
      "Resource": "arn:aws:ecr:<region>:<account>:repository/simventory"
    },
    {
      "Sid": "TaskDefinitions",
      "Effect": "Allow",
      "Action": ["ecs:DescribeTaskDefinition", "ecs:RegisterTaskDefinition", "ecs:DescribeTasks"],
      "Resource": "*"
    },
    {
      "Sid": "Service",
      "Effect": "Allow",
      "Action": ["ecs:DescribeServices", "ecs:UpdateService"],
      "Resource": "arn:aws:ecs:<region>:<account>:service/simventory/simventory-service"
    },
    {
      "Sid": "RunMigrateTask",
      "Effect": "Allow",
      "Action": "ecs:RunTask",
      "Resource": "arn:aws:ecs:<region>:<account>:task-definition/simventory:*",
      "Condition": { "ArnEquals": { "ecs:cluster": "arn:aws:ecs:<region>:<account>:cluster/simventory" } }
    },
    {
      "Sid": "PassExecutionRole",
      "Effect": "Allow",
      "Action": "iam:PassRole",
      "Resource": "arn:aws:iam::<account>:role/ecsTaskExecutionRole",
      "Condition": { "StringEquals": { "iam:PassedToService": "ecs-tasks.amazonaws.com" } }
    },
    {
      "Sid": "ReadMigrateLogs",
      "Effect": "Allow",
      "Action": "logs:GetLogEvents",
      "Resource": "arn:aws:logs:<region>:<account>:log-group:/ecs/simventory:*"
    }
  ]
}
```

Why the unusual ones are there:
- **`ecs:RegisterTaskDefinition` / `DescribeTaskDefinition` on `*`**: these actions don't support narrower resources.
- **`iam:PassRole`**: registering a task definition that names `ecsTaskExecutionRole`, and running a task with it, counts as "handing that role to ECS". Without this, anyone who could register task definitions could hand ECS any role in the account. The condition limits it to ECS tasks.
- **`ecs:RunTask` limited to the `simventory` cluster**: it can start the migrate task, but nowhere else.

### 5e. Store the settings in GitHub

**Repository → Settings → Secrets and variables → Actions → Variables tab → New repository variable**, one for each:

| Name | Value |
|---|---|
| `AWS_REGION` | `us-east-1` (yours) |
| `AWS_ROLE_ARN` | `arn:aws:iam::<account>:role/simventory-github-deploy` |
| `ECR_REPOSITORY` | `simventory` |
| `ECS_CLUSTER` | `simventory` |
| `ECS_SERVICE` | `simventory-service` |
| `TASK_FAMILY` | `simventory` |
| `APP_URL` | `http://<alb-dns-name>` (no slash at the end) |

**Variables, not secrets:** none of these is secret. A role ARN is useless without a token that matches the trust policy. Variables show up readably in logs, which helps when debugging.

### 5f. Try it

**Your task:** add a temporary job to `deploy.yml` that proves the connection works:

- it `needs: test` and only runs on pushes and manual runs
- it has `permissions:` with `contents: read` **and `id-token: write`**, which lets the job ask GitHub for an OIDC token
- it runs `aws-actions/configure-aws-credentials@v6` with `role-to-assume` and `aws-region` from your variables
- then `aws sts get-caller-identity`

**Hints:**
- `${{ vars.AWS_ROLE_ARN }}` reads a repository variable.
- `id-token: write` sounds alarming. It doesn't let the job write anything to your repository; it only allows the job to *request* an OIDC token.
- GitHub's runners come with the AWS CLI and `jq` already installed.

**Check it works:** the job's output shows an ARN like `arn:aws:sts::<account>:assumed-role/simventory-github-deploy/GitHubActions`. Then open a pull request: the job doesn't run there at all. Once it works, delete the temporary job; [Lesson 6](#lesson-6-push-the-image-to-ecr) starts the real one.

> **On a paid plan or a public repository** you could put the deploy job in a GitHub **environment** called `production` and require reviewers there. Note that a job that uses an environment gets a different `sub`, ending in `:environment:production` instead of `:ref:refs/heads/main`, so the trust policy must change to match.

<details>
<summary>Reference solution: the temporary job</summary>

```yaml
  whoami:
    needs: test
    if: github.event_name != 'pull_request'
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.AWS_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}
      - run: aws sts get-caller-identity
```
</details>

<details>
<summary>Reference solution: the same AWS setup with the CLI</summary>

Save the trust policy from 5c as `trust-github.json` and the permissions from 5d as `deploy-policy.json`, with your values filled in. Then:

```powershell
aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com --client-id-list sts.amazonaws.com
aws iam create-role --role-name simventory-github-deploy --assume-role-policy-document file://trust-github.json
aws iam put-role-policy --role-name simventory-github-deploy --policy-name deploy-simventory --policy-document file://deploy-policy.json

$ACCOUNT = (aws sts get-caller-identity --query Account --output text)
gh variable set AWS_REGION --body us-east-1
gh variable set AWS_ROLE_ARN --body "arn:aws:iam::${ACCOUNT}:role/simventory-github-deploy"
gh variable set ECR_REPOSITORY --body simventory
gh variable set ECS_CLUSTER --body simventory
gh variable set ECS_SERVICE --body simventory-service
gh variable set TASK_FAMILY --body simventory
gh variable set APP_URL --body "http://<alb-dns-name>"
```

AWS no longer needs a certificate thumbprint for GitHub's provider; it checks GitHub's certificate itself.
</details>

---

## Lesson 6: Push the image to ECR

**Why:** This is the first step that changes something in AWS. Two decisions come first:

- **Tag every image with the commit hash** (`${{ github.sha }}`), not `latest` or `v5`. Then any running task tells you exactly which code it's running: look at its image tag and `git show` that commit. There's never a question of "which `latest` is this?"
- **Make tags immutable** in ECR, so once a tag is pushed it can never point at a different image. If the commit hash says `3f2a9c1`, the image is guaranteed to be the one built from it.

**Your task:**

1. Turn on tag immutability for the `simventory` repository: **ECR → Repositories → simventory → Edit → Tag immutability → Immutable**. (Existing tags stay. From now on, don't push `latest` again: with immutable tags, the second push of the same tag fails.)
2. Add a **lifecycle policy** so old images don't pile up: **Lifecycle policy → Create rule**, "Image count more than **20**", tag status **any**, action **expire**. Every push adds an image, and storage is charged per GB.
3. Start the **`deploy`** job in `deploy.yml`, replacing the temporary `whoami` job:
   - `needs: test`, only on pushes and manual runs, `timeout-minutes: 30`
   - permissions `contents: read` and `id-token: write`
   - **download** the `image` artifact
   - configure AWS credentials (as in Lesson 5)
   - log in to ECR
   - load the image, tag it `<registry>/<repository>:<commit hash>` and push it

**Hints:**
- `actions/download-artifact@v8` with `name: image` puts `image.tar.gz` in the working folder. `gunzip -c image.tar.gz | docker load` restores `simventory:ci`.
- `aws-actions/amazon-ecr-login@v2` logs Docker in to ECR. Give the step an `id: ecr`, and the registry address is `${{ steps.ecr.outputs.registry }}`.
- Inside `run:`, GitHub provides `$GITHUB_SHA`, the full commit hash.
- Make **re-running** a failed deploy work. The image may already be in ECR, and with immutable tags a second push fails. Check first with `aws ecr describe-images --image-ids imageTag=$GITHUB_SHA`, and skip the push if it's there.
- Later steps need the full image name. Write it to the step's outputs with `echo "image=$IMAGE" >> "$GITHUB_OUTPUT"` (the step needs an `id`). A later step reads it as `${{ steps.<id>.outputs.image }}`.
- Put the variables in a top-level `env:` block (`AWS_REGION: ${{ vars.AWS_REGION }}`, and so on). Then every `run:` script can use `$ECR_REPOSITORY`.

**Check it works:**
- **ECR → simventory → Images** lists an image tagged with the commit hash of your push (compare with `git log -1 --format=%H`).
- Re-run the deploy job (**Re-run jobs → Re-run failed jobs**, or **Re-run all jobs**): it says the image is already in ECR, and doesn't fail.

<details>
<summary>Reference solution: the start of the deploy job</summary>

At the top of the file, under `permissions:`:

```yaml
env:
  AWS_REGION: ${{ vars.AWS_REGION }}
  ECR_REPOSITORY: ${{ vars.ECR_REPOSITORY }}
  ECS_CLUSTER: ${{ vars.ECS_CLUSTER }}
  ECS_SERVICE: ${{ vars.ECS_SERVICE }}
  TASK_FAMILY: ${{ vars.TASK_FAMILY }}
  APP_URL: ${{ vars.APP_URL }}
```

The job, after `test`:

```yaml
  deploy:
    needs: test
    if: github.event_name != 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 30
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/download-artifact@v8
        with:
          name: image

      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.AWS_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}

      - name: Log in to ECR
        id: ecr
        uses: aws-actions/amazon-ecr-login@v2

      - name: Push the image
        id: push
        env:
          IMAGE: ${{ steps.ecr.outputs.registry }}/${{ vars.ECR_REPOSITORY }}:${{ github.sha }}
        run: |
          if aws ecr describe-images --repository-name "$ECR_REPOSITORY" \
               --image-ids imageTag="$GITHUB_SHA" >/dev/null 2>&1; then
            echo "$IMAGE is already in ECR (a re-run): not pushing it again."
          else
            gunzip -c image.tar.gz | docker load
            docker tag simventory:ci "$IMAGE"
            docker push "$IMAGE"
          fi
          echo "image=$IMAGE" >> "$GITHUB_OUTPUT"
```

Tag immutability and the lifecycle policy with the CLI:

```powershell
aws ecr put-image-tag-mutability --repository-name simventory --image-tag-mutability IMMUTABLE
aws ecr put-lifecycle-policy --repository-name simventory --lifecycle-policy-text file://ecr-lifecycle.json
```

`ecr-lifecycle.json`:

```json
{
  "rules": [
    {
      "rulePriority": 1,
      "description": "Keep the 20 newest images",
      "selection": { "tagStatus": "any", "countType": "imageCountMoreThan", "countNumber": 20 },
      "action": { "type": "expire" }
    }
  ]
}
```
</details>

---

## Lesson 7: Migrate, then deploy

**Why:** The image is in ECR. The rest is what `deploy.ps1` already does after its push, so this lesson is a translation from PowerShell into bash:

| `deploy.ps1` | The deploy job |
|---|---|
| Copy the latest task definition, change only the image, register it as a new revision | the same, with `jq` instead of `ConvertFrom-Json` |
| With `-migrate`: run `scripts/migrate.mjs` as a one-off task on the new revision; stop if it fails | the same. For now it runs **every time**; [Lesson 8](#lesson-8-approve-schema-changes-before-they-run) adds the approval. |
| `update-service`, then poll until the rollout is `COMPLETED` or `FAILED` | the same |
| Request `/api/health` | the same, with `curl` |

**Why migrate before updating the service?** If the migration fails, the service hasn't been touched: the old version keeps running against the old schema, and nothing is broken. The other order could put new code live against a schema it doesn't understand.

**Your task:** add three steps to the `deploy` job, after the push:

1. **Register a task definition revision.** Download the current definition with `aws ecs describe-task-definition --task-definition "$TASK_FAMILY" --query taskDefinition`. With `jq`, set `.containerDefinitions[0].image` to the new image, and keep **only** the fields `register-task-definition` accepts. Register it, and output the new revision's ARN.
2. **Run the migrations:**
   - read the service's network configuration (its subnets, security group and public IP setting) with `describe-services --query 'services[0].networkConfiguration'`
   - `aws ecs run-task` on the new revision, with that network configuration and a command override of `node scripts/migrate.mjs` for the `app` container
   - wait for the task to stop
   - print its CloudWatch log lines
   - **fail the job** if the container's exit code isn't `0`
3. **Deploy:** `update-service` with the new revision. Then every 15 seconds, for up to 15 minutes, read that deployment's `rolloutState`: stop with success on `COMPLETED`, with an error on `FAILED`. Finally, `curl -f "$APP_URL/api/health"`.

**Hints:**
- `describe-task-definition` returns read-only fields (`revision`, `status`, `registeredAt`, `taskDefinitionArn`…) that `register-task-definition` rejects. `deploy.ps1` keeps a list of the fields to keep. In `jq`, `{family, cpu, memory, ...}` builds an object with just those keys, and `with_entries(select(.value != null))` drops the ones that aren't set.
- Save JSON to files and pass them as `file://network.json`. Bash quoting of JSON inside a command line gets messy fast.
- `aws ecs wait tasks-stopped --cluster ... --tasks <arn>` waits up to 10 minutes.
- The exit code is at `tasks[0].containers[0].exitCode`, and the reason for stopping at `tasks[0].stoppedReason`. A task that never started (it couldn't pull the image, for example) has no exit code at all.
- The log stream is named `<prefix>/<container>/<task-id>`. The prefix and log group are in the task definition's `logConfiguration`, which you already have in a file.
- The ECS service query from `deploy.ps1` works unchanged: `services[0].deployments[?taskDefinition=='<arn>'] | [0].rolloutState`.
- `curl --retry 5 --retry-all-errors --retry-delay 5` rides out a moment of 502s from the load balancer right after the switch.
- GitHub runs each `run:` with `bash -e -o pipefail`, so any failing command fails the step. Use `|| true` where a failure is fine, such as reading logs that might not exist.
- `echo "::error::message"` puts the message on the run's summary page.

**Check it works:**
- Push a visible change (e.g. a word on the login page). The deploy job's log shows:
  - `Registered simventory:N`
  - the migrate task's `Migrations complete.`
  - `IN_PROGRESS` lines, then `COMPLETED`
  - `{"status":"ok","database":"up"}`
- The change is live at your ALB address.
- **ECS → simventory-service → Deployments** shows the new revision, and its image tag is your commit hash.

<details>
<summary>Reference solution: the three steps</summary>

```yaml
      - name: Register a task definition revision
        id: taskdef
        env:
          IMAGE: ${{ steps.push.outputs.image }}
        run: |
          aws ecs describe-task-definition --task-definition "$TASK_FAMILY" \
            --query taskDefinition --output json > current.json
          echo "Based on $(jq -r '"\(.family):\(.revision) (\(.containerDefinitions[0].image))"' current.json)"
          # Keep only the fields register-task-definition accepts (as deploy.ps1 does),
          # and swap in the new image.
          jq --arg image "$IMAGE" '
            .containerDefinitions[0].image = $image
            | {family, taskRoleArn, executionRoleArn, networkMode, containerDefinitions, volumes,
               placementConstraints, requiresCompatibilities, cpu, memory, runtimePlatform, ephemeralStorage}
            | with_entries(select(.value != null))' current.json > new.json
          ARN=$(aws ecs register-task-definition --cli-input-json file://new.json \
                  --query taskDefinition.taskDefinitionArn --output text)
          echo "Registered ${ARN##*/}"
          echo "arn=$ARN" >> "$GITHUB_OUTPUT"

      - name: Run the migrations
        env:
          TASK_DEF: ${{ steps.taskdef.outputs.arn }}
        run: |
          # The service's own subnets and security group, so the task can reach RDS.
          aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
            --query 'services[0].networkConfiguration' --output json > network.json
          TASK=$(aws ecs run-task --cluster "$ECS_CLUSTER" --launch-type FARGATE \
                   --task-definition "$TASK_DEF" --network-configuration file://network.json \
                   --overrides '{"containerOverrides":[{"name":"app","command":["node","scripts/migrate.mjs"]}]}' \
                   --started-by github-actions --query 'tasks[0].taskArn' --output text)
          if [[ "$TASK" != arn:* ]]; then echo "::error::run-task didn't start the migrate task."; exit 1; fi
          echo "Started ${TASK##*/}; waiting for it to finish"
          aws ecs wait tasks-stopped --cluster "$ECS_CLUSTER" --tasks "$TASK"

          read -r EXIT REASON < <(aws ecs describe-tasks --cluster "$ECS_CLUSTER" --tasks "$TASK" \
            --query 'tasks[0].[containers[0].exitCode, stoppedReason]' --output text)

          GROUP=$(jq -r '.containerDefinitions[0].logConfiguration.options["awslogs-group"]' new.json)
          PREFIX=$(jq -r '.containerDefinitions[0].logConfiguration.options["awslogs-stream-prefix"]' new.json)
          aws logs get-log-events --log-group-name "$GROUP" --log-stream-name "$PREFIX/app/${TASK##*/}" \
            --query 'events[].message' --output text || true

          if [[ "$EXIT" != "0" ]]; then
            echo "::error::Migrations failed (exit code $EXIT, $REASON). The service was NOT updated."
            exit 1
          fi

      - name: Deploy to ECS
        env:
          TASK_DEF: ${{ steps.taskdef.outputs.arn }}
        run: |
          aws ecs update-service --cluster "$ECS_CLUSTER" --service "$ECS_SERVICE" \
            --task-definition "$TASK_DEF" --query service.serviceName --output text
          DEADLINE=$((SECONDS + 15 * 60))
          while (( SECONDS < DEADLINE )); do
            read -r STATE RUNNING FAILED < <(aws ecs describe-services \
              --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
              --query "services[0].deployments[?taskDefinition=='$TASK_DEF'] | [0].[rolloutState, runningCount, failedTasks]" \
              --output text)
            echo "$STATE  running=$RUNNING failed=$FAILED"
            case "$STATE" in
              COMPLETED) exit 0 ;;
              FAILED) echo "::error::The rollout failed. ECS rolled back to the previous version; see the service's Events tab."; exit 1 ;;
            esac
            sleep 15
          done
          echo "::error::The rollout didn't finish within 15 minutes. Check the service's Deployments and Events tabs."
          exit 1

      - name: Check /api/health
        run: curl -fsS --retry 5 --retry-all-errors --retry-delay 5 "$APP_URL/api/health"
```

`${TASK##*/}` is bash for "everything after the last `/`": the task ID at the end of the ARN.
</details>

---

## Lesson 8: Approve schema changes before they run

**Why:** The pipeline now applies every new migration the moment it reaches `main`. For most migrations, such as a new table or a new nullable column, that's what you want. But a migration can also **drop a column or a table**, and then the data is gone. `drizzle-kit generate` writes the SQL for you, and it's easy to merge a migration nobody actually read. Reviewing the TypeScript change isn't the same as reading `DROP COLUMN`.

So add a gate: **ordinary pushes deploy on their own, but a push that brings new migrations stops and waits** until someone has read the SQL and approved it.

**Why not GitHub's built-in approvals?** GitHub can require reviewers before a job runs, through **environments**, but not for private repositories on the Free plan. So the approval here is a **manual run of the workflow**: you start it from the Actions tab and type in the commit hash you reviewed.

```
push ──▶ test ──▶ check-migrations ──┬── nothing new in drizzle/ ──────────────▶ deploy (no migrate task)
                                     └── new migrations ──▶ STOP: SQL in the run summary
                                                             "approve with a manual run"

Run workflow, approve_migrations = <commit hash> ──▶ test ──▶ check-migrations ──▶ deploy (with migrate task)
```

**How does the pipeline know what's new?** Every image is tagged with its commit hash ([Lesson 6](#lesson-6-push-the-image-to-ecr)), so the image the service is running *right now* tells you which commit is live. Compare `drizzle/` between that commit and the one being deployed:

```bash
git diff --name-only "$LIVE_SHA" "$GITHUB_SHA" -- drizzle/
```

Comparing against what's actually live, rather than the previous commit, matters. If you push three commits at once, or a deploy failed last time, the migrations in between are still counted.

**The rules:**

| Situation | Result |
|---|---|
| No changes in `drizzle/` since the live commit | deploy, without running the migrate task |
| Changes in `drizzle/`, on a push | **don't deploy**. Show the new SQL in the run summary, and a warning saying how to approve. |
| Changes in `drizzle/`, on a manual run whose `approve_migrations` matches the commit being deployed | deploy, **with** the migrate task |
| Changes in `drizzle/`, on a manual run with a different hash | **fail**: `main` moved on after you reviewed it, so review again |
| The live image tag isn't a commit hash (e.g. `v3` from `deploy.ps1`) | can't tell what's new, so treat it as having migrations. List every SQL file. |

**Your task:**

1. Add an input to the `workflow_dispatch` trigger: `approve_migrations`, a string, empty by default.
2. Write **`.github/migration-gate.sh`**, which applies the rules above. It reads `LIVE_SHA`, `APPROVED_SHA` and `GITHUB_SHA` from the environment, and writes `migrate=true|false` and `deploy=true|false` to `$GITHUB_OUTPUT`.
3. Add a job, **`check-migrations`**, between `test` and `deploy`:
   - `needs: test`, only on pushes and manual runs, permissions `contents: read` and `id-token: write`
   - checks out the code with **full history**
   - configures AWS credentials
   - finds the live commit: the service's current task definition, then its image tag
   - runs the gate script
   - passes the gate's two outputs on as **job outputs**
4. Change `deploy`:
   - it `needs: check-migrations`
   - it runs only `if: needs.check-migrations.outputs.deploy == 'true'`
   - the "Run the migrations" step runs only if `migrate` is `'true'`

**Hints:**
- `actions/checkout` fetches only the latest commit by default. `fetch-depth: 0` fetches all history, so the live commit exists locally for the diff.
- Inside `run:`, the input is `${{ inputs.approve_migrations }}`. Pass it to the script through `env:`. **Never** paste `${{ ... }}` with user input straight into a script: the text would become part of the script, and a crafted value could run commands.
- The live image is `aws ecs describe-services ... --query 'services[0].taskDefinition'`, then `describe-task-definition ... --query 'taskDefinition.containerDefinitions[0].image'`. `${IMAGE##*:}` keeps what's after the last `:`, which is the tag.
- Check that the tag is a real commit before diffing: it must match `^[0-9a-f]{40}$` **and** `git cat-file -e "$LIVE_SHA^{commit}"` must succeed. A tag like `v3` could also be the name of a git tag, which is why the hash check comes first.
- Write the SQL to **`$GITHUB_STEP_SUMMARY`**. Markdown written there appears on the run's summary page, so put each file in a ` ```sql ` block. Read each file from the commit being deployed with `git show "$GITHUB_SHA:<path>"`.
- `--diff-filter=AM` lists only added or modified files, so a deleted file doesn't break `git show`.
- `echo "::warning title=Deploy paused::..."` shows a yellow annotation on the run, without failing it.
- Accept a **short** hash (7 or more characters) as well as the full one: `[[ "$GITHUB_SHA" == "$APPROVED_SHA"* ]]`.
- Job outputs: under the job, `outputs: { migrate: ${{ steps.gate.outputs.migrate }} }`. A later job reads them as `needs.check-migrations.outputs.migrate`. Outputs are always strings, so compare with `'true'`, in quotes.
- Test the script locally in Git Bash before pushing. Make a scratch repo with a couple of commits, then run it with `GITHUB_OUTPUT=out GITHUB_STEP_SUMMARY=summary LIVE_SHA=<hash> GITHUB_SHA=<hash> bash migration-gate.sh` and look at `out` and `summary`.

**How you'll approve, from now on:**

1. A push with a schema change finishes with a yellow **"Deploy paused"** warning. The `deploy` job shows as skipped.
2. Open the run → **Summary**. Read the SQL under **New database migrations**. Ask yourself: does anything here drop or rename something the *running* version still uses? (See [Lesson 9](#migrations-only-go-forward).)
3. Copy the commit hash from the warning.
4. **Actions → Build, test and deploy → Run workflow**, branch `main`, paste the hash into **approve_migrations** → **Run workflow**.

From PowerShell: `gh workflow run deploy.yml -f approve_migrations=<hash>`.

**Check it works:**
- **A push with no schema change** deploys as before. The `check-migrations` log says `No migration changes since the live version`, and the migrate step is skipped.
- **A push with a harmless migration** stops. Add `website: text("website")` to `suppliers` in `db/schema.ts`, run `npm run db:generate`, and push.
  - The run shows "Deploy paused", and the summary shows the `ALTER TABLE "suppliers" ADD COLUMN "website" text;` SQL.
  - The live app is unchanged.
- **Approve it** with the hash: that run migrates and deploys.
- **An old hash** is refused: run the workflow again with the hash of an *earlier* commit. `check-migrations` fails with "Approval doesn't match".
- The **first** pipeline deploy after using `deploy.ps1 -tag vN` asks for approval even without new SQL. That's the "can't tell" rule, and after one approved deploy the live tag is a commit hash again.

(Don't want that `website` column? Removing it is a migration too, a destructive one, and the gate will ask you to approve it. That's the point.)

<details>
<summary>Reference solution: .github/migration-gate.sh</summary>

```bash
#!/usr/bin/env bash
# Decides whether this run may deploy, and whether it must run the migrations.
#
# Inputs (environment variables):
#   LIVE_SHA      the image tag the ECS service runs now: the commit that's live
#   APPROVED_SHA  the commit hash typed into a manual run (empty on a push)
#   GITHUB_SHA    the commit this run would deploy (set by GitHub)
# Outputs (written to $GITHUB_OUTPUT):
#   migrate=true|false   are there migrations the live version doesn't have?
#   deploy=true|false    may this run deploy?
set -euo pipefail

LIVE_SHA="${LIVE_SHA:-}"
APPROVED_SHA="${APPROVED_SHA:-}"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/stdout}"

if [[ "$LIVE_SHA" =~ ^[0-9a-f]{40}$ ]] && git cat-file -e "${LIVE_SHA}^{commit}" 2>/dev/null; then
  CHANGED=$(git diff --name-only "$LIVE_SHA" "$GITHUB_SHA" -- drizzle/)
  if [[ -z "$CHANGED" ]]; then
    echo "No migration changes since the live version (${LIVE_SHA:0:7})."
    echo "migrate=false" >> "$GITHUB_OUTPUT"
    echo "deploy=true" >> "$GITHUB_OUTPUT"
    exit 0
  fi
  {
    echo "## New database migrations"
    echo "Changes to \`drizzle/\` between the live version \`${LIVE_SHA:0:7}\` and \`${GITHUB_SHA:0:7}\`:"
    echo
    for f in $(git diff --name-only --diff-filter=AM "$LIVE_SHA" "$GITHUB_SHA" -- 'drizzle/*.sql'); do
      echo "### \`$f\`"
      echo '```sql'
      git show "$GITHUB_SHA:$f"
      echo '```'
    done
  } >> "$SUMMARY"
else
  {
    echo "## New database migrations"
    echo "The live image tag \`${LIVE_SHA:-unknown}\` isn't a commit in this repository, so the pipeline"
    echo "can't tell which migrations are new. Check the files in \`drizzle/\` yourself:"
    echo
    git ls-files 'drizzle/*.sql' | while read -r f; do echo "- \`$f\`"; done
  } >> "$SUMMARY"
fi

echo "migrate=true" >> "$GITHUB_OUTPUT"

if [[ -z "$APPROVED_SHA" ]]; then
  echo "deploy=false" >> "$GITHUB_OUTPUT"
  echo "::warning title=Deploy paused::This commit brings database migrations. Read them in the run summary, then approve: Actions > this workflow > Run workflow, approve_migrations = ${GITHUB_SHA}"
elif [[ ${#APPROVED_SHA} -ge 7 && "$GITHUB_SHA" == "$APPROVED_SHA"* ]]; then
  echo "Migrations approved for ${GITHUB_SHA:0:7}."
  echo "deploy=true" >> "$GITHUB_OUTPUT"
else
  echo "::error title=Approval doesn't match::You approved '$APPROVED_SHA', but main is now at ${GITHUB_SHA}. Read the run summary again and approve that commit."
  exit 1
fi
```
</details>

<details>
<summary>Reference solution: the check-migrations job and the changes to deploy</summary>

The trigger:

```yaml
  workflow_dispatch:
    inputs:
      approve_migrations:
        description: "Commit hash whose migrations you reviewed (leave empty if there are none)"
        type: string
        default: ""
```

The new job:

```yaml
  check-migrations:
    needs: test
    if: github.event_name != 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
      id-token: write # lets the job ask GitHub for an OIDC token for AWS
    outputs:
      migrate: ${{ steps.gate.outputs.migrate }}
      deploy: ${{ steps.gate.outputs.deploy }}
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0 # full history, so the live commit can be compared

      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.AWS_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}

      - name: Find the live commit
        id: live
        run: |
          TD=$(aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
                 --query 'services[0].taskDefinition' --output text)
          IMAGE=$(aws ecs describe-task-definition --task-definition "$TD" \
                 --query 'taskDefinition.containerDefinitions[0].image' --output text)
          echo "Live: $IMAGE"
          echo "sha=${IMAGE##*:}" >> "$GITHUB_OUTPUT"

      - name: Look for new migrations
        id: gate
        env:
          LIVE_SHA: ${{ steps.live.outputs.sha }}
          APPROVED_SHA: ${{ inputs.approve_migrations }}
        run: bash .github/migration-gate.sh
```

In `deploy`, the header becomes:

```yaml
  deploy:
    needs: check-migrations
    if: needs.check-migrations.outputs.deploy == 'true'
```

and the migrate step gets a condition:

```yaml
      - name: Run the migrations
        if: needs.check-migrations.outputs.migrate == 'true'
```

`deploy` no longer needs to list `test`: `check-migrations` already needs it, and the artifact from `test` is still available to download.
</details>

---

## Lesson 9: Safety nets

**Why:** The pipeline works. Now make it hard to hurt yourself when things go wrong: two pushes close together, a version that crashes on start, or a bad release you need to undo quickly.

### One deploy at a time

Push twice within a minute, and two deploy jobs could run at once, both registering revisions and updating the service. Add to the `deploy` job:

```yaml
    concurrency:
      group: production
      cancel-in-progress: false
```

A second deploy now **waits** for the first to finish, then runs. `cancel-in-progress: false` matters: cancelling a deploy halfway through, perhaps between the migrations and the service update, is worse than waiting a few minutes.

### Automatic rollback if the new version won't start

If a new version crashes on start or fails its health checks, ECS keeps replacing the task, and by default it never gives up. The **deployment circuit breaker** notices repeated failures, marks the deployment `FAILED`, and with `rollback=true` **puts the previous revision back**. The deploy job sees `FAILED` and goes red, and the app keeps running on the old version.

It may already be on: when you create a service in the console, it usually turns on the circuit breaker with rollback, and sets the percentages below, by default. Check first:

```powershell
aws ecs describe-services --cluster simventory --services simventory-service --query 'services[0].deploymentConfiguration'
```

If the output shows `"enable": true`, `"rollback": true`, `"minimumHealthyPercent": 100` and `"maximumPercent": 200`, there's nothing to do; skip to the next paragraph. Otherwise, turn it on once, from PowerShell:

```powershell
aws ecs update-service --cluster simventory --service simventory-service --deployment-configuration "deploymentCircuitBreaker={enable=true,rollback=true},maximumPercent=200,minimumHealthyPercent=100"
```

(Or in the console: **ECS → simventory-service → Update service → Deployment configuration**. Under **Deployment failure detection**, a section of its own below **Deployment options**, tick **Use the Amazon ECS deployment circuit breaker** and **Rollback on failures**. The two percentages are under **Deployment options**.)

`minimumHealthyPercent=100` and `maximumPercent=200` mean ECS starts the new task **alongside** the old one, and only stops the old one once the new one is healthy. With one task, that's a deploy without downtime.

### A summary on every run

Add a last step to `deploy` that writes a small table to `$GITHUB_STEP_SUMMARY`: the result, the commit, the image, the task definition revision, whether migrations ran, and the URL. Give it `if: always()` so it's written even when an earlier step fails. That's when you'll want it most.

### Protect `main` (optional)

**Settings → Rules → Rulesets → New branch ruleset**, targeting `main`: require a pull request before merging, and require the **`test`** status check to pass. Then broken code can't even reach `main`: the PR shows the failure, and the merge button stays grey.

> **Plan note:** rulesets and branch protection are enforced on **private** repositories only on paid plans (GitHub Pro, Team or Enterprise). On the Free plan, skip this. The pipeline still won't deploy a commit that fails `test`, and pull requests still show the ❌.

### Roll back

A release went out, it's live and healthy, but it has a bug. You don't have to wait for a fix. Point the service at the previous revision:

```powershell
.\deploy.ps1 -rollback <revision>
```

Find the revision number in the last good deploy's run summary, or under **ECS → Task definitions → simventory**. A rollback doesn't touch the database, which leads to the next point.

### Migrations only go forward

Drizzle has no "undo" for a migration, and rolling back the code doesn't roll back the schema. And for a minute or two during every deploy, the old version is still running, against the **new** schema. So write schema changes that the previous version can live with:

| Change | Safe in one release? | How |
|---|---|---|
| Add a table, or a nullable column | ✅ | The old code just ignores it |
| Add a `NOT NULL` column | ⚠ | Give it a default, or the old code's inserts fail |
| Rename a column | ❌ | Release 1: add the new column and write to both. Release 2: switch reads, then drop the old one. |
| Drop a column | ❌ | Release 1: stop using it in the code. Release 2: drop it. |

This is what to look for when the gate shows you the SQL.

**Check it works:**
- Push two small commits a few seconds apart. The second run's deploy job shows **"Waiting for a pending job to complete"** before it starts.
- Deploy a version that can't start, then watch it roll back. On a branch, change the `CMD` in the Dockerfile to `["node", "nonexistent.js"]` and merge it.
  - The smoke test catches it first, so the pipeline never deploys it. That's the first safety net doing its job.
  - To see the circuit breaker itself, temporarily skip the smoke test step (`if: false`). The rollout ends `FAILED`, the service's Events tab shows "rolling back", and the ALB keeps serving the old version.
  - Revert both changes.
- Each successful run's summary page shows the deploy table.

<details>
<summary>Reference solution: the complete .github/workflows/deploy.yml</summary>

```yaml
name: Build, test and deploy

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:
    inputs:
      approve_migrations:
        description: "Commit hash whose migrations you reviewed (leave empty if there are none)"
        type: string
        default: ""

# The default for every job: read the code, nothing else.
permissions:
  contents: read

env:
  AWS_REGION: ${{ vars.AWS_REGION }}
  ECR_REPOSITORY: ${{ vars.ECR_REPOSITORY }}
  ECS_CLUSTER: ${{ vars.ECS_CLUSTER }}
  ECS_SERVICE: ${{ vars.ECS_SERVICE }}
  TASK_FAMILY: ${{ vars.TASK_FAMILY }}
  APP_URL: ${{ vars.APP_URL }}

jobs:
  # ------------------------------------------------------------------ 1. test
  # Runs on every push and pull request. No AWS access.
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v7

      - uses: actions/setup-node@v7
        with:
          node-version: 22
          cache: npm

      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck

      - uses: docker/setup-buildx-action@v4

      - name: Build the image
        uses: docker/build-push-action@v7
        with:
          context: .
          platforms: linux/amd64
          tags: simventory:ci
          load: true
          cache-from: type=gha
          cache-to: type=gha,mode=max

      - name: Smoke test
        run: bash .github/smoke-test.sh simventory:ci

      - name: Save the image
        if: github.event_name != 'pull_request'
        run: docker save simventory:ci | gzip > image.tar.gz

      - uses: actions/upload-artifact@v7
        if: github.event_name != 'pull_request'
        with:
          name: image
          path: image.tar.gz
          retention-days: 1 # only the deploy job needs it
          compression-level: 0 # already gzipped

  # ------------------------------------------------------- 2. check-migrations
  # Does this deploy bring migrations, and if so, has someone approved them?
  check-migrations:
    needs: test
    if: github.event_name != 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
      id-token: write # lets the job ask GitHub for an OIDC token for AWS
    outputs:
      migrate: ${{ steps.gate.outputs.migrate }}
      deploy: ${{ steps.gate.outputs.deploy }}
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0 # full history, so the live commit can be compared

      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.AWS_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}

      - name: Find the live commit
        id: live
        run: |
          TD=$(aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
                 --query 'services[0].taskDefinition' --output text)
          IMAGE=$(aws ecs describe-task-definition --task-definition "$TD" \
                 --query 'taskDefinition.containerDefinitions[0].image' --output text)
          echo "Live: $IMAGE"
          echo "sha=${IMAGE##*:}" >> "$GITHUB_OUTPUT"

      - name: Look for new migrations
        id: gate
        env:
          LIVE_SHA: ${{ steps.live.outputs.sha }}
          APPROVED_SHA: ${{ inputs.approve_migrations }}
        run: bash .github/migration-gate.sh

  # ----------------------------------------------------------------- 3. deploy
  deploy:
    needs: check-migrations
    if: needs.check-migrations.outputs.deploy == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 30
    permissions:
      contents: read
      id-token: write
    concurrency:
      group: production # one deploy at a time; a newer one waits its turn
      cancel-in-progress: false
    steps:
      - uses: actions/download-artifact@v8
        with:
          name: image

      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.AWS_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}

      - name: Log in to ECR
        id: ecr
        uses: aws-actions/amazon-ecr-login@v2

      - name: Push the image
        id: push
        env:
          IMAGE: ${{ steps.ecr.outputs.registry }}/${{ vars.ECR_REPOSITORY }}:${{ github.sha }}
        run: |
          if aws ecr describe-images --repository-name "$ECR_REPOSITORY" \
               --image-ids imageTag="$GITHUB_SHA" >/dev/null 2>&1; then
            echo "$IMAGE is already in ECR (a re-run): not pushing it again."
          else
            gunzip -c image.tar.gz | docker load
            docker tag simventory:ci "$IMAGE"
            docker push "$IMAGE"
          fi
          echo "image=$IMAGE" >> "$GITHUB_OUTPUT"

      - name: Register a task definition revision
        id: taskdef
        env:
          IMAGE: ${{ steps.push.outputs.image }}
        run: |
          aws ecs describe-task-definition --task-definition "$TASK_FAMILY" \
            --query taskDefinition --output json > current.json
          echo "Based on $(jq -r '"\(.family):\(.revision) (\(.containerDefinitions[0].image))"' current.json)"
          # Keep only the fields register-task-definition accepts (as deploy.ps1 does),
          # and swap in the new image.
          jq --arg image "$IMAGE" '
            .containerDefinitions[0].image = $image
            | {family, taskRoleArn, executionRoleArn, networkMode, containerDefinitions, volumes,
               placementConstraints, requiresCompatibilities, cpu, memory, runtimePlatform, ephemeralStorage}
            | with_entries(select(.value != null))' current.json > new.json
          ARN=$(aws ecs register-task-definition --cli-input-json file://new.json \
                  --query taskDefinition.taskDefinitionArn --output text)
          echo "Registered ${ARN##*/}"
          echo "arn=$ARN" >> "$GITHUB_OUTPUT"

      - name: Run the migrations
        if: needs.check-migrations.outputs.migrate == 'true'
        env:
          TASK_DEF: ${{ steps.taskdef.outputs.arn }}
        run: |
          # The service's own subnets and security group, so the task can reach RDS.
          aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
            --query 'services[0].networkConfiguration' --output json > network.json
          TASK=$(aws ecs run-task --cluster "$ECS_CLUSTER" --launch-type FARGATE \
                   --task-definition "$TASK_DEF" --network-configuration file://network.json \
                   --overrides '{"containerOverrides":[{"name":"app","command":["node","scripts/migrate.mjs"]}]}' \
                   --started-by github-actions --query 'tasks[0].taskArn' --output text)
          if [[ "$TASK" != arn:* ]]; then echo "::error::run-task didn't start the migrate task."; exit 1; fi
          echo "Started ${TASK##*/}; waiting for it to finish"
          aws ecs wait tasks-stopped --cluster "$ECS_CLUSTER" --tasks "$TASK"

          read -r EXIT REASON < <(aws ecs describe-tasks --cluster "$ECS_CLUSTER" --tasks "$TASK" \
            --query 'tasks[0].[containers[0].exitCode, stoppedReason]' --output text)

          GROUP=$(jq -r '.containerDefinitions[0].logConfiguration.options["awslogs-group"]' new.json)
          PREFIX=$(jq -r '.containerDefinitions[0].logConfiguration.options["awslogs-stream-prefix"]' new.json)
          aws logs get-log-events --log-group-name "$GROUP" --log-stream-name "$PREFIX/app/${TASK##*/}" \
            --query 'events[].message' --output text || true

          if [[ "$EXIT" != "0" ]]; then
            echo "::error::Migrations failed (exit code $EXIT, $REASON). The service was NOT updated."
            exit 1
          fi

      - name: Deploy to ECS
        env:
          TASK_DEF: ${{ steps.taskdef.outputs.arn }}
        run: |
          aws ecs update-service --cluster "$ECS_CLUSTER" --service "$ECS_SERVICE" \
            --task-definition "$TASK_DEF" --query service.serviceName --output text
          DEADLINE=$((SECONDS + 15 * 60))
          while (( SECONDS < DEADLINE )); do
            read -r STATE RUNNING FAILED < <(aws ecs describe-services \
              --cluster "$ECS_CLUSTER" --services "$ECS_SERVICE" \
              --query "services[0].deployments[?taskDefinition=='$TASK_DEF'] | [0].[rolloutState, runningCount, failedTasks]" \
              --output text)
            echo "$STATE  running=$RUNNING failed=$FAILED"
            case "$STATE" in
              COMPLETED) exit 0 ;;
              FAILED) echo "::error::The rollout failed. ECS rolled back to the previous version; see the service's Events tab."; exit 1 ;;
            esac
            sleep 15
          done
          echo "::error::The rollout didn't finish within 15 minutes. Check the service's Deployments and Events tabs."
          exit 1

      - name: Check /api/health
        run: curl -fsS --retry 5 --retry-all-errors --retry-delay 5 "$APP_URL/api/health"

      - name: Summary
        if: always()
        env:
          IMAGE: ${{ steps.push.outputs.image }}
          TASK_DEF: ${{ steps.taskdef.outputs.arn }}
        run: |
          {
            echo "## Deploy"
            echo "| | |"
            echo "|---|---|"
            echo "| Result | ${{ job.status }} |"
            echo "| Commit | \`${GITHUB_SHA:0:7}\` |"
            echo "| Image | \`${IMAGE:-not pushed}\` |"
            echo "| Task definition | \`${TASK_DEF##*/}\` |"
            echo "| Migrations | ${{ needs.check-migrations.outputs.migrate == 'true' && 'ran' || 'none new' }} |"
            echo "| App | $APP_URL |"
          } >> "$GITHUB_STEP_SUMMARY"
```
</details>

---

## Lesson 10 (stretch): Deploy the Lambda functions too

**Why:** The follow-up reminder from [SERVERLESS.md](SERVERLESS.md) still ships with `deploy-function.ps1`, and only for `simventory-followup`, not the notify function. The same idea works here: a push that changes the functions deploys them. They're separate from the container, so they get their own workflow, which only runs when their code changes.

**Your task:**

1. Create **`.github/workflows/functions.yml`**, triggered by:
   - a push to `main` that changes `functions/**`, `db/schema.ts` (the follow-up imports it) or `package-lock.json` (a dependency update changes the bundle)
   - `workflow_dispatch`
2. One job that:
   - checks out the code and sets up Node 22
   - runs `npm ci` and `npm run typecheck`
   - runs `npm run build:followup` and `npm run build:notify`
   - zips each `index.js` **at the root** of its own zip
   - configures AWS credentials and, for each function, runs `aws lambda update-function-code`, then `aws lambda wait function-updated`
3. Let the deploy role update the two functions. Add an inline policy to `simventory-github-deploy` that allows `lambda:UpdateFunctionCode` and `lambda:GetFunctionConfiguration` (the waiter uses it) on the two function ARNs.

**Hints:**
- `on.push.paths` takes a list of glob patterns. The workflow only runs when at least one changed file matches.
- `zip -j` ("junk paths") stores just the file name, so `index.js` lands at the root of the zip, not under `dist/followup/`. Lambda looks for `index.js` at the top.
- `--zip-file fileb://...`, with **`fileb`** (binary), as in `deploy-function.ps1`.
- Both workflows trigger on `push` to `main`, so the same trust policy covers this one. No changes there.
- **Order matters if a function needs a schema change.** This workflow doesn't wait for the main pipeline's migration approval. If a function starts reading a new column, deploy the migration first (push it on its own and approve it), then the function change.

**Check it works:** change the log message in `functions/followup-notify/index.ts` and push. The **Deploy the Lambda functions** workflow runs (and the main pipeline too, since every push triggers it). Both functions' **Last modified** times in the Lambda console update, and the next run of the notify function logs your new message. A push that only touches `app/` doesn't start this workflow.

<details>
<summary>Reference solution: .github/workflows/functions.yml</summary>

```yaml
name: Deploy the Lambda functions

on:
  push:
    branches: [main]
    paths:
      - "functions/**"
      - "db/schema.ts"
      - "package-lock.json"
  workflow_dispatch:

permissions:
  contents: read

jobs:
  deploy:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      contents: read
      id-token: write
    concurrency:
      group: lambda
      cancel-in-progress: false
    env:
      AWS_REGION: ${{ vars.AWS_REGION }}
    steps:
      - uses: actions/checkout@v7

      - uses: actions/setup-node@v7
        with:
          node-version: 22
          cache: npm

      - run: npm ci
      - run: npm run typecheck

      - name: Bundle both functions
        run: |
          npm run build:followup
          npm run build:notify
          # -j: store index.js at the root of the zip, not under dist/...
          zip -j dist/followup.zip dist/followup/index.js
          zip -j dist/followup-notify.zip dist/followup-notify/index.js

      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.AWS_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}

      - name: Upload
        run: |
          for fn in followup followup-notify; do
            echo "==> simventory-$fn"
            aws lambda update-function-code --function-name "simventory-$fn" \
              --zip-file "fileb://dist/$fn.zip" --query CodeSize --output text
            aws lambda wait function-updated --function-name "simventory-$fn"
          done
```

The extra permissions, as an inline policy named `deploy-lambda`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["lambda:UpdateFunctionCode", "lambda:GetFunctionConfiguration"],
      "Resource": [
        "arn:aws:lambda:<region>:<account>:function:simventory-followup",
        "arn:aws:lambda:<region>:<account>:function:simventory-followup-notify"
      ]
    }
  ]
}
```
</details>

---

## Lesson 11: Costs, cleanup and troubleshooting

### Rough costs

Check the current GitHub and AWS pricing pages.

| Resource | Approx. |
|---|---|
| GitHub Actions minutes, private repo on Free | 2,000 minutes a month included. One run is about 5–8 minutes (less once the Docker cache is warm). Public repos: free. |
| Artifact storage | 500 MB included on Free. The image artifact (~75 MB) is kept for one day. |
| GitHub Actions cache (Docker layers) | free, up to 10 GB per repository; older entries are evicted automatically |
| ECR storage | $0.10 per GB a month. 20 images at ~110 MB each ≈ **$0.20 / month** |
| The migrate task | a few seconds of Fargate, only when there are new migrations: well under $0.01 |
| IAM, the OIDC provider, variables | free |

### Tear down

To stop automatic deploys but keep everything else, the quickest way is **Actions → Build, test and deploy → ⋯ → Disable workflow**. To remove the pipeline completely:

1. **GitHub:** delete `.github/workflows/deploy.yml` (and `functions.yml`), then delete the repository variables (**Settings → Secrets and variables → Actions → Variables**).
2. **IAM → Roles:** delete `simventory-github-deploy`.
3. **IAM → Identity providers:** delete `token.actions.githubusercontent.com`, unless something else in your account uses it.
4. **ECR:** optionally remove the lifecycle policy and turn tag immutability off again if you go back to `deploy.ps1` with reused tags.
5. **ECS:** the circuit breaker can stay on. It costs nothing and protects manual deploys, too.

If you're also tearing down the AWS resources from [CONTAINERIZE.md](CONTAINERIZE.md#tear-down-after-grading-in-this-order), disable the workflow **first**, so a push doesn't try to deploy to a service that's being deleted.

### Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| The workflow never runs | The file isn't in `.github/workflows/`, it's on another branch, or the YAML is invalid | Check the path and branch. The Actions tab shows "Invalid workflow file" with the line number for YAML errors. |
| `Invalid workflow file … mapping values are not allowed` / `did not find expected key` | YAML indentation | Two spaces per level, no tabs. Keys under a step line up with `name:`/`uses:`. |
| `npm run lint` fails on GitHub but you didn't change those files | Formatting the Linux checkout sees and your Windows checkout hides (see the next row) | `npm run format`, commit, push |
| `npm run lint` fails **locally** with "Formatter would have printed" and the diff shows `␍` | Git converts line endings to CRLF on Windows (`core.autocrlf=true`); Biome expects LF | Add a `.gitattributes` file containing `* text=auto eol=lf`, then run `git add --renormalize .`. Your checkout then uses LF, like GitHub's. |
| `Could not load credentials from any providers` / `Credentials could not be loaded` | The job doesn't have `id-token: write` | Add it to that job's `permissions:` ([Lesson 5](#5f-try-it)) |
| `Not authorized to perform sts:AssumeRoleWithWebIdentity` | The token's `sub` doesn't match the trust policy: wrong repository name, the old vs new subject format, the run isn't on `main`, or the job uses an `environment:` | Compare with [Lesson 5b](#5b-work-out-your-repositorys-subject). To see the real `sub`, see the note below this table. |
| `AccessDenied … ecr:InitiateLayerUpload` (or another ECR action) | The policy's repository ARN doesn't match: wrong region, account or name | Check `arn:aws:ecr:<region>:<account>:repository/simventory` |
| `… is not authorized to perform: iam:PassRole` | Missing `PassExecutionRole` statement, or the task definition also names a **task role** | Add the statement. If your task definition has a `taskRoleArn`, add that role's ARN to its `Resource` too. |
| `ImageTagAlreadyExistsException` | Pushing a tag that's already in ECR, with immutable tags | The reference push step checks first. Never push `latest` with immutable tags. |
| The deploy job is **skipped** after a push | New migrations are waiting for approval | Read the run summary, then approve ([Lesson 8](#lesson-8-approve-schema-changes-before-they-run)) |
| `check-migrations` fails: "Approval doesn't match" | `main` moved on after you reviewed it, or the hash has a typo | Review the latest run's summary and approve **that** commit |
| Every push asks for approval, even without new SQL | The live image tag isn't a commit hash (after `deploy.ps1 -tag vN`, or a rollback to such a revision) | Approve one deploy. Afterwards the live tag is a commit hash again. |
| `fatal: bad object` / `unknown revision` in `check-migrations` | Checked out without history | `fetch-depth: 0` on that job's checkout |
| Smoke test: `/api/health never reported the database as up` | The app can't reach Postgres, or doesn't start | The app logs are printed below the error. Run the script locally in Git Bash to reproduce it. |
| Smoke test: `SESSION_PASSWORD must be set…` in the logs | The secret wasn't passed or is too short | The script must pass a 64-character `SESSION_PASSWORD` to the app container |
| Smoke test: `port is already allocated` (locally) | Something else uses port 3100 | `SMOKE_PORT=3200 bash .github/smoke-test.sh simventory:ci` |
| `next build` fails in `docker build` with a type error in `functions/` | `tsconfig.json` includes every `.ts` file, so the app's build type-checks the functions too | Fix the error. The `typecheck` step catches it first. |
| Migrate task fails: `timeout` / `ECONNREFUSED` connecting to RDS | The task didn't get the service's network settings, so it can't reach the database | The step must pass the service's `networkConfiguration` (subnets, `simventory-app-sg`, public IP on) |
| Migrate task: exit code `None`, `CannotPullContainerError` | The task never started | Same causes as in [CONTAINERIZE.md, troubleshooting](CONTAINERIZE.md#troubleshooting): public IP, execution role, image URI |
| Rollout ends `FAILED` | The new tasks failed health checks; the circuit breaker rolled back | The service's **Events** tab and the stopped tasks' **Stopped reason** and logs say why. The smoke test passed, so look for differences from production: env vars, secrets, RDS. |
| The rollout times out after 15 minutes | No circuit breaker, so ECS keeps retrying a failing task | Turn on the circuit breaker ([Lesson 9](#automatic-rollback-if-the-new-version-wont-start)) |
| `curl: (22) … 503` at the health check | The new version is up but can't reach the database | Same as a 503 from the ALB in the Docker guide: check the task's logs and the security group chain |
| Artifact `image` not found when re-running only the deploy job | The artifact expired (kept for one day) | **Re-run all jobs**, which rebuilds and re-tests the image |

**Seeing the token's real `sub`:** add this step, temporarily, to a job that has `id-token: write`. It prints only the token's claims, never the token itself:

```yaml
      - name: Show OIDC claims (debug)
        run: |
          TOKEN=$(curl -sSf -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
            "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=sts.amazonaws.com" | jq -r .value)
          node -e 'const c=JSON.parse(Buffer.from(process.argv[1].split(".")[1],"base64url"));console.log({sub:c.sub,aud:c.aud,ref:c.ref,event_name:c.event_name})' "$TOKEN"
```

Copy the `sub` exactly into the trust policy.

**Where to look first:** the run's **Summary** page, which shows annotations (errors and warnings) and the tables the jobs write. Then the failed step's log. For deploy problems, check **ECS → simventory-service → Events** as well.
