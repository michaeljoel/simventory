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
