param(
  [switch]$DryRun,
  [string]$ImageTag = 'latest'
)

$ErrorActionPreference = 'Stop'

Write-Output "CloudSpace AWS CLI Full Deployment Pipeline"
Write-Output "DryRun=$DryRun | ImageTag=$ImageTag"

& "$PSScriptRoot\01-vpc-network.ps1" -DryRun:$DryRun
& "$PSScriptRoot\02-iam-and-secrets.ps1" -DryRun:$DryRun
& "$PSScriptRoot\03-rds-and-s3.ps1" -DryRun:$DryRun
& "$PSScriptRoot\04-ecr-and-docker.ps1" -DryRun:$DryRun -ImageTag $ImageTag
& "$PSScriptRoot\05-alb-and-asg.ps1" -DryRun:$DryRun
& "$PSScriptRoot\06-cloudwatch.ps1" -DryRun:$DryRun

if (-not $DryRun) {
  . "$PSScriptRoot\config.ps1"
  $state = Get-AwsState
  Write-Output "=== Deployment Complete ==="
  Write-Output "App URL:              http://$($state.AlbDns)"
  Write-Output "RDS Endpoint:         $($state.RdsEndpoint)"
  Write-Output "S3 Bucket:            $($state.S3BucketName)"
  Write-Output "CloudWatch Dashboard: $($state.CloudWatchDashboard)"
}
