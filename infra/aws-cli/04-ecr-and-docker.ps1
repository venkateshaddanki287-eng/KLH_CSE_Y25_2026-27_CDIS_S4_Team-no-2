param([switch]$DryRun, [string]$ImageTag = 'latest')
. "$PSScriptRoot\config.ps1"

$c = $script:AwsCfg
$prefix = "$($c.ProjectName)-$($c.Environment)"
$backendRepo = "$($c.ProjectName)-backend"
$frontendRepo = "$($c.ProjectName)-frontend"
$repoRoot = (Resolve-Path "$PSScriptRoot\..\..").Path

Write-Output "=== Step 04: Amazon ECR Repositories & Docker Build/Push ($prefix) ==="
if ($DryRun) {
  Write-Output "[DRY RUN] ECR repos: $backendRepo, $frontendRepo (scanOnPush=true, AES256, lifecycle keep last 10)"
  Write-Output "[DRY RUN] Build & push docker/backend.Dockerfile and docker/frontend.Dockerfile with tag '$ImageTag'"
  exit 0
}

$identity = Assert-AwsCliReady
$accountId = $identity.Account
$registry = "$accountId.dkr.ecr.$($c.Region).amazonaws.com"

$lifecyclePolicy = @'
{
  "rules": [
    {
      "rulePriority": 1,
      "description": "Keep last 10 images",
      "selection": {
        "tagStatus": "any",
        "countType": "imageCountMoreThan",
        "countNumber": 10
      },
      "action": { "type": "expire" }
    }
  ]
}
'@
$lcPath = Join-Path $env:TEMP "$prefix-ecr-lc.json"
Set-Content -Path $lcPath -Value $lifecyclePolicy -Encoding ASCII

foreach ($repo in @($backendRepo, $frontendRepo)) {
  $null = Invoke-AwsOptional @('ecr', 'create-repository', '--repository-name', $repo, '--image-scanning-configuration', 'scanOnPush=true', '--encryption-configuration', 'encryptionType=AES256', '--region', $c.Region)
  aws ecr put-lifecycle-policy --repository-name $repo --lifecycle-policy-text "file://$lcPath" --region $c.Region | Out-Null
}
Remove-Item -Force -ErrorAction SilentlyContinue $lcPath

# Authenticate Docker to ECR (use cmd pipeline to avoid PowerShell 5.1 BOM/CRLF encoding corruption)
cmd /c "aws ecr get-login-password --region $($c.Region) | docker login --username AWS --password-stdin $registry"
if ($LASTEXITCODE -ne 0) { throw "Docker ECR login failed." }

$backendUri = "$registry/${backendRepo}:$ImageTag"
$frontendUri = "$registry/${frontendRepo}:$ImageTag"

docker build -f "$repoRoot\docker\backend.Dockerfile" -t $backendUri $repoRoot
if ($LASTEXITCODE -ne 0) { throw "Backend Docker build failed." }
docker push $backendUri
if ($LASTEXITCODE -ne 0) { throw "Backend Docker push failed." }

docker build -f "$repoRoot\docker\frontend.Dockerfile" -t $frontendUri $repoRoot
if ($LASTEXITCODE -ne 0) { throw "Frontend Docker build failed." }
docker push $frontendUri
if ($LASTEXITCODE -ne 0) { throw "Frontend Docker push failed." }

Set-AwsStateValue 'BackendImageUri' $backendUri
Set-AwsStateValue 'FrontendImageUri' $frontendUri
Set-AwsStateValue 'EcrRepositories' @($backendRepo, $frontendRepo)
Write-Output "Pushed $backendUri and $frontendUri"
