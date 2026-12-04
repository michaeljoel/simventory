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
