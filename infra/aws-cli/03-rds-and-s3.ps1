param([switch]$DryRun)
. "$PSScriptRoot\config.ps1"

$c = $script:AwsCfg
$prefix = "$($c.ProjectName)-$($c.Environment)"
$dbSubnetGroup = "$prefix-rds-subnet-group"
$dbIdentifier = "$prefix-mysql"

Write-Output "=== Step 03: Amazon RDS (MySQL 8.4) & Amazon S3 Private Bucket ($prefix) ==="
if ($DryRun) {
  Write-Output "[DRY RUN] RDS DB Subnet Group: $dbSubnetGroup (private DB subnets 10.0.21.0/24, 10.0.22.0/24)"
  Write-Output "[DRY RUN] RDS MySQL $($c.DbEngineVersion): $dbIdentifier ($($c.DbInstanceClass), $($c.DbAllocatedGb)GB gp3 encrypted, Multi-AZ=$($c.DbMultiAz), no public access)"
  Write-Output "[DRY RUN] S3 Bucket: private, Block Public Access, versioning, SSE-AES256, lifecycle policy, tenant prefix orgs/*"
  exit 0
}

$null = Assert-AwsCliReady
$state = Get-AwsState
$bucketName = $state.S3BucketName
$dbSubnets = @($state.DbSubnets)
$rdsSg = $state.SecurityGroups.Rds

# 1. Amazon S3 Bucket (private tenant-isolated file storage)
$createArgs = @('s3api', 'create-bucket', '--bucket', $bucketName, '--region', $c.Region)
if ($c.Region -ne 'us-east-1') {
  $createArgs += @('--create-bucket-configuration', "LocationConstraint=$($c.Region)")
}
$null = Invoke-AwsOptional $createArgs

aws s3api put-public-access-block --bucket $bucketName --public-access-block-configuration 'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true' --region $c.Region | Out-Null
aws s3api put-bucket-versioning --bucket $bucketName --versioning-configuration 'Status=Enabled' --region $c.Region | Out-Null

$encDoc = '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
$encPath = Join-Path $env:TEMP "$prefix-s3-enc.json"
Set-Content -Path $encPath -Value $encDoc -Encoding ASCII
aws s3api put-bucket-encryption --bucket $bucketName --server-side-encryption-configuration "file://$encPath" --region $c.Region | Out-Null
Remove-Item -Force -ErrorAction SilentlyContinue $encPath

$lifecycleDoc = @'
{
  "Rules": [
    {
      "ID": "CleanupMultipartAndOldVersions",
      "Status": "Enabled",
      "Filter": {},
      "AbortIncompleteMultipartUpload": { "DaysAfterInitiation": 7 },
      "NoncurrentVersionExpiration": { "NoncurrentDays": 30 }
    }
  ]
}
'@
$lcPath = Join-Path $env:TEMP "$prefix-s3-lc.json"
Set-Content -Path $lcPath -Value $lifecycleDoc -Encoding ASCII
aws s3api put-bucket-lifecycle-configuration --bucket $bucketName --lifecycle-configuration "file://$lcPath" --region $c.Region | Out-Null
Remove-Item -Force -ErrorAction SilentlyContinue $lcPath

# 2. Amazon RDS Subnet Group & MySQL 8.4 Instance
$subnetGrpArgs = @('rds', 'create-db-subnet-group', '--db-subnet-group-name', $dbSubnetGroup, '--db-subnet-group-description', 'CloudSpace private DB subnets', '--subnet-ids') + $dbSubnets + @('--region', $c.Region)
$null = Invoke-AwsOptional $subnetGrpArgs

$secretJson = (Invoke-AwsJson @('secretsmanager', 'get-secret-value', '--secret-id', $state.SecretName)).SecretString | ConvertFrom-Json

$rdsArgs = @(
  'rds', 'create-db-instance',
  '--db-instance-identifier', $dbIdentifier,
  '--db-instance-class', $c.DbInstanceClass,
  '--engine', 'mysql',
  '--engine-version', $c.DbEngineVersion,
  '--master-username', $secretJson.MYSQL_USER,
  '--master-user-password', $secretJson.MYSQL_PASSWORD,
  '--db-name', $c.DbName,
  '--allocated-storage', "$($c.DbAllocatedGb)",
  '--storage-type', 'gp3',
  '--storage-encrypted',
  '--db-subnet-group-name', $dbSubnetGroup,
  '--vpc-security-group-ids', $rdsSg,
  '--no-publicly-accessible',
  '--backup-retention-period', '1',
  '--enable-cloudwatch-logs-exports', 'error', 'slowquery',
  '--auto-minor-version-upgrade',
  '--copy-tags-to-snapshot'
)
if ($c.DbMultiAz) { $rdsArgs += '--multi-az' } else { $rdsArgs += '--no-multi-az' }

$null = Invoke-AwsJson $rdsArgs
Write-Output "Waiting for RDS instance $dbIdentifier to become available..."
aws rds wait db-instance-available --db-instance-identifier $dbIdentifier --region $c.Region
$dbInfo = (Invoke-AwsJson @('rds', 'describe-db-instances', '--db-instance-identifier', $dbIdentifier)).DBInstances[0]
$dbEndpoint = $dbInfo.Endpoint.Address

Set-AwsStateValue 'RdsIdentifier' $dbIdentifier
Set-AwsStateValue 'RdsEndpoint' $dbEndpoint
Set-AwsStateValue 'RdsSubnetGroup' $dbSubnetGroup
Write-Output "RDS Endpoint=$dbEndpoint | S3 Bucket=$bucketName"
