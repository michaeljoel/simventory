<#
.SYNOPSIS
  Build, push and deploy a new version of Simventory to ECS Fargate.

.DESCRIPTION
  1. Builds the Docker image for linux/amd64 and pushes it to ECR as simventory:<Tag>.
  2. Registers a new task definition revision: a copy of the latest one with only
     the image changed, so HOSTNAME, the health check, secrets and logging carry over.
  3. With -Migrate, runs scripts/migrate.mjs as a one-off task on the new revision
     and stops if it fails.
  4. Updates the service to the new revision, waits for the rollout and checks /api/health.

.EXAMPLE
  .\deploy.ps1 -Tag v2
.EXAMPLE
  .\deploy.ps1 -Tag v3 -Migrate        # the release includes new files in drizzle/
.EXAMPLE
  .\deploy.ps1 -Rollback 3             # point the service back at revision 3; no build
#>
[CmdletBinding(DefaultParameterSetName = "Deploy")]
param(
  [Parameter(Mandatory, ParameterSetName = "Deploy")]
  [ValidatePattern('^[A-Za-z0-9_.-]+$')]
  [string]$Tag,

  [Parameter(ParameterSetName = "Deploy")]
  [switch]$Migrate,

  [Parameter(Mandatory, ParameterSetName = "Rollback")]
  [int]$Rollback,

  [string]$Region = "us-east-1",
  [string]$Cluster = "simventory",
  [string]$Service = "simventory-service",
  [string]$Repository = "simventory",
  [string]$Family = "simventory",
  [int]$TimeoutMinutes = 15
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Write-Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }

# Runs a native command and stops the script if it fails.
function Invoke-Native {
  param([scriptblock]$Command, [string]$What)
  $output = & $Command
  if ($LASTEXITCODE -ne 0) { throw "$What failed (exit code $LASTEXITCODE)." }
  return $output
}

function Wait-Rollout {
  param([string]$TaskDefArn)
  Write-Step "Waiting for the rollout (health checks, then draining the old task)"
  $deadline = (Get-Date).AddMinutes($TimeoutMinutes)
  while ((Get-Date) -lt $deadline) {
    $d = Invoke-Native { aws ecs describe-services --cluster $Cluster --services $Service --region $Region --query "services[0].deployments[?taskDefinition=='$TaskDefArn'] | [0].{state:rolloutState,reason:rolloutStateReason,running:runningCount,failed:failedTasks}" --output json } "describe-services" | ConvertFrom-Json
    Write-Host ("    {0}  running={1} failed={2}" -f $d.state, $d.running, $d.failed)
    if ($d.state -eq "COMPLETED") { return }
    if ($d.state -eq "FAILED") { throw "Rollout failed: $($d.reason)" }
    Start-Sleep -Seconds 15
  }
  throw "Rollout didn't finish within $TimeoutMinutes minutes. Check the service's Deployments and Events tabs."
}

function Test-Health {
  $tgArn = Invoke-Native { aws ecs describe-services --cluster $Cluster --services $Service --region $Region --query "services[0].loadBalancers[0].targetGroupArn" --output text } "describe-services"
  $lbArn = Invoke-Native { aws elbv2 describe-target-groups --target-group-arns $tgArn --region $Region --query "TargetGroups[0].LoadBalancerArns[0]" --output text } "describe-target-groups"
  $dns = Invoke-Native { aws elbv2 describe-load-balancers --load-balancer-arns $lbArn --region $Region --query "LoadBalancers[0].DNSName" --output text } "describe-load-balancers"
  Write-Step "Checking http://$dns/api/health"
  try {
    $r = Invoke-WebRequest -Uri "http://$dns/api/health" -UseBasicParsing -TimeoutSec 15
    Write-Host "    HTTP $($r.StatusCode) $($r.Content)" -ForegroundColor Green
  } catch {
    Write-Warning "Health check request failed: $($_.Exception.Message)"
  }
  Write-Host "`nApp: http://$dns"
}

# ---------------------------------------------------------------- rollback
if ($PSCmdlet.ParameterSetName -eq "Rollback") {
  $taskDefArn = Invoke-Native { aws ecs describe-task-definition --task-definition "${Family}:$Rollback" --region $Region --query "taskDefinition.taskDefinitionArn" --output text } "describe-task-definition"
  $image = Invoke-Native { aws ecs describe-task-definition --task-definition "${Family}:$Rollback" --region $Region --query "taskDefinition.containerDefinitions[0].image" --output text } "describe-task-definition"
  Write-Step "Rolling back to ${Family}:$Rollback ($image)"
  Invoke-Native { aws ecs update-service --cluster $Cluster --service $Service --task-definition $taskDefArn --region $Region --query "service.serviceName" --output text } "update-service" | Out-Null
  Wait-Rollout $taskDefArn
  Test-Health
  return
}

# ---------------------------------------------------------------- deploy
Write-Step "Checking prerequisites"
Invoke-Native { docker info --format "{{.ServerVersion}}" } "docker info (is Docker Desktop running?)" | Out-Null
$account = Invoke-Native { aws sts get-caller-identity --query Account --output text } "aws sts get-caller-identity (are you logged in?)"
$registry = "$account.dkr.ecr.$Region.amazonaws.com"
$image = "$registry/${Repository}:$Tag"

# Don't overwrite an image that's already deployed somewhere.
# (Windows PowerShell turns redirected stderr into errors under "Stop", so relax it here:
#  describe-images writes an error to stderr when the tag doesn't exist, which is the good case.)
$ErrorActionPreference = "Continue"
$existing = aws ecr describe-images --repository-name $Repository --image-ids imageTag=$Tag --region $Region --query "imageDetails[0].imageDigest" --output text 2>$null
$tagLookupExit = $LASTEXITCODE
$dirty = git status --porcelain 2>$null
$ErrorActionPreference = "Stop"
if ($tagLookupExit -eq 0 -and $existing -and $existing -ne "None") {
  throw "Tag '$Tag' already exists in ECR. Use a new tag, e.g. the next version number."
}

if ($dirty) { Write-Warning "You have uncommitted changes. The image will include them, but git won't record which code '$Tag' was built from." }

Write-Step "Building $image"
# Pipe through cmd: Windows PowerShell 5.1 re-encodes native-to-native pipes, which corrupts the token (ECR answers 400).
Invoke-Native { cmd /c "aws ecr get-login-password --region $Region | docker login --username AWS --password-stdin $registry" } "docker login to ECR" | Out-Null
# Called directly (not through Invoke-Native) so the build output streams to the console.
docker build --platform linux/amd64 -t $image .
if ($LASTEXITCODE -ne 0) { throw "docker build failed (exit code $LASTEXITCODE)." }

Write-Step "Pushing $image"
docker push $image
if ($LASTEXITCODE -ne 0) { throw "docker push failed (exit code $LASTEXITCODE)." }

Write-Step "Registering a new task definition revision"
$td = (Invoke-Native { aws ecs describe-task-definition --task-definition $Family --region $Region --output json } "describe-task-definition" | Out-String | ConvertFrom-Json).taskDefinition
Write-Host "    based on ${Family}:$($td.revision) ($($td.containerDefinitions[0].image))"
$td.containerDefinitions[0].image = $image
$keep = "family", "taskRoleArn", "executionRoleArn", "networkMode", "containerDefinitions", "volumes",
        "placementConstraints", "requiresCompatibilities", "cpu", "memory", "runtimePlatform", "ephemeralStorage"
$new = [ordered]@{}
foreach ($k in $keep) { if ($null -ne $td.$k) { $new[$k] = $td.$k } }
$tdFile = Join-Path $env:TEMP "simventory-task-def.json"
$new | ConvertTo-Json -Depth 20 | Out-File -Encoding ascii $tdFile
try {
  $taskDefArn = Invoke-Native { aws ecs register-task-definition --cli-input-json "file://$tdFile" --region $Region --query "taskDefinition.taskDefinitionArn" --output text } "register-task-definition"
} finally { Remove-Item $tdFile -ErrorAction SilentlyContinue }
Write-Host "    registered $($taskDefArn.Split('/')[-1])"

if ($Migrate) {
  Write-Step "Running migrations on the new revision"
  # Reuse the service's own subnets and security group, so the task can reach RDS.
  $net = Invoke-Native { aws ecs describe-services --cluster $Cluster --services $Service --region $Region --query "services[0].networkConfiguration" --output json } "describe-services" | Out-String
  $netFile = Join-Path $env:TEMP "simventory-net.json"
  $ovFile = Join-Path $env:TEMP "simventory-migrate.json"
  $net | Out-File -Encoding ascii $netFile
  '{"containerOverrides":[{"name":"app","command":["node","scripts/migrate.mjs"]}]}' | Out-File -Encoding ascii $ovFile
  try {
    $taskArn = Invoke-Native { aws ecs run-task --cluster $Cluster --launch-type FARGATE --task-definition $taskDefArn --network-configuration "file://$netFile" --overrides "file://$ovFile" --region $Region --query "tasks[0].taskArn" --output text } "run-task (migrate)"
  } finally { Remove-Item $netFile, $ovFile -ErrorAction SilentlyContinue }
  $taskId = $taskArn.Split('/')[-1]
  Write-Host "    task $taskId; waiting for it to finish"
  Invoke-Native { aws ecs wait tasks-stopped --cluster $Cluster --tasks $taskArn --region $Region } "waiting for the migrate task"
  $exit = Invoke-Native { aws ecs describe-tasks --cluster $Cluster --tasks $taskArn --region $Region --query "tasks[0].containers[0].exitCode" --output text } "describe-tasks"

  $logOpts = $td.containerDefinitions[0].logConfiguration.options
  $stream = "$($logOpts.'awslogs-stream-prefix')/app/$taskId"
  $env:PYTHONUTF8 = "1"
  $ErrorActionPreference = "Continue"
  aws logs get-log-events --log-group-name $logOpts.'awslogs-group' --log-stream-name $stream --region $Region --query "events[].message" --output text 2>$null |
    ForEach-Object { Write-Host "    $_" }
  $ErrorActionPreference = "Stop"

  if ($exit -ne "0") {
    throw "Migrations failed (exit code $exit). The service was NOT updated; it's still on the previous revision."
  }
}

Write-Step "Deploying $($taskDefArn.Split('/')[-1]) to $Service"
Invoke-Native { aws ecs update-service --cluster $Cluster --service $Service --task-definition $taskDefArn --region $Region --query "service.serviceName" --output text } "update-service" | Out-Null
Wait-Rollout $taskDefArn
Test-Health

Write-Host "`nDeployed $image as $($taskDefArn.Split('/')[-1])." -ForegroundColor Green
Write-Host "Roll back with: .\deploy.ps1 -Rollback $($td.revision)"
