param([switch]$DryRun)
. "$PSScriptRoot\config.ps1"

$c = $script:AwsCfg
$prefix = "$($c.ProjectName)-$($c.Environment)"
$roleName = "$prefix-ec2-role"
$profileName = "$prefix-ec2-profile"
$secretName = "$($c.ProjectName)/$($c.Environment)/app"

Write-Output "=== Step 02: IAM Least-Privilege Role, Instance Profile & Secrets Manager ($prefix) ==="
if ($DryRun) {
  Write-Output "[DRY RUN] IAM Role: $roleName + Instance Profile: $profileName"
  Write-Output "[DRY RUN] Policies: SSM Session Manager, CloudWatch Agent, ECR pull, S3 orgs/* prefix, Secrets Manager read"
  Write-Output "[DRY RUN] Secret: $secretName (generated strong DB password)"
  exit 0
}

$identity = Assert-AwsCliReady
$accountId = $identity.Account
$bucketName = "$($c.ProjectName)-$($c.Environment)-docs-$accountId-$($c.Region)"
Set-AwsStateValue 'S3BucketName' $bucketName

$trustDoc = @'
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "Service": "ec2.amazonaws.com" },
      "Action": "sts:AssumeRole"
    }
  ]
}
'@
$trustPath = Join-Path $env:TEMP "$prefix-trust.json"
Set-Content -Path $trustPath -Value $trustDoc -Encoding ASCII

$null = Invoke-AwsOptional @('iam', 'create-role', '--role-name', $roleName, '--assume-role-policy-document', "file://$trustPath")
Remove-Item -Force -ErrorAction SilentlyContinue $trustPath

aws iam attach-role-policy --role-name $roleName --policy-arn 'arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore' | Out-Null
aws iam attach-role-policy --role-name $roleName --policy-arn 'arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy' | Out-Null

$inlinePolicy = @{
  Version   = '2012-10-17'
  Statement = @(
    @{
      Sid      = 'EcrPull'
      Effect   = 'Allow'
      Action   = @(
        'ecr:GetAuthorizationToken',
        'ecr:BatchCheckLayerAvailability',
        'ecr:GetDownloadUrlForLayer',
        'ecr:BatchGetImage'
      )
      Resource = '*'
    },
    @{
      Sid      = 'S3TenantPrefixAccess'
      Effect   = 'Allow'
      Action   = @('s3:GetObject', 's3:PutObject', 's3:DeleteObject')
      Resource = "arn:aws:s3:::$bucketName/orgs/*"
    },
    @{
      Sid       = 'S3ListTenantPrefix'
      Effect    = 'Allow'
      Action    = @('s3:ListBucket')
      Resource  = "arn:aws:s3:::$bucketName"
      Condition = @{ StringLike = @{ 's3:prefix' = @('orgs/*') } }
    },
    @{
      Sid      = 'ReadAppSecrets'
      Effect   = 'Allow'
      Action   = @('secretsmanager:GetSecretValue')
      Resource = "arn:aws:secretsmanager:$($c.Region):$accountId`:secret:$secretName*"
    },
    @{
      Sid      = 'CloudWatchLogsWrite'
      Effect   = 'Allow'
      Action   = @('logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents', 'logs:DescribeLogStreams')
      Resource = "arn:aws:logs:$($c.Region):$accountId`:log-group:/$($c.ProjectName)/*"
    }
  )
} | ConvertTo-Json -Depth 8
$policyPath = Join-Path $env:TEMP "$prefix-inline-policy.json"
[System.IO.File]::WriteAllText($policyPath, $inlinePolicy, [System.Text.UTF8Encoding]::new($false))
aws iam put-role-policy --role-name $roleName --policy-name "$prefix-app-policy" --policy-document "file://$policyPath"
if ($LASTEXITCODE -ne 0) { throw "put-role-policy failed" }
Remove-Item -Force -ErrorAction SilentlyContinue $policyPath

$null = Invoke-AwsOptional @('iam', 'create-instance-profile', '--instance-profile-name', $profileName)
$null = Invoke-AwsOptional @('iam', 'add-role-to-instance-profile', '--instance-profile-name', $profileName, '--role-name', $roleName)

# Generate cryptographically strong DB password stored only in AWS Secrets Manager.
$bytes = New-Object byte[] 24
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$dbPassword = ([Convert]::ToBase64String($bytes) -replace '[+/=]', '') + 'Aa1!'

$secretPayload = @{
  MYSQL_DATABASE   = $c.DbName
  MYSQL_USER       = $c.DbMasterUser
  MYSQL_PASSWORD   = $dbPassword
  # Enabled so the unchanged demo frontend ("Try the demo", email-only login/signup) works immediately on the ALB.
  # Switch ENABLE_DEMO_AUTH to "false" in Secrets Manager for strict password-only production deployments.
  ENABLE_DEMO_AUTH = 'true'
  AUTO_SEED        = 'true'
} | ConvertTo-Json -Depth 4
$secretPath = Join-Path $env:TEMP "$prefix-secret.json"
[System.IO.File]::WriteAllText($secretPath, $secretPayload, [System.Text.UTF8Encoding]::new($false))

$secretCheck = Invoke-AwsOptional @('secretsmanager', 'describe-secret', '--secret-id', $secretName, '--region', $c.Region)
if ($secretCheck.ExitCode -ne 0) {
  $secretArn = (Invoke-AwsJson @('secretsmanager', 'create-secret', '--name', $secretName, '--description', 'CloudSpace RDS and runtime credentials', '--secret-string', "file://$secretPath")).ARN
} else {
  $secretArn = ($secretCheck.Output | ConvertFrom-Json).ARN
  aws secretsmanager put-secret-value --secret-id $secretName --secret-string "file://$secretPath" --region $c.Region | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "put-secret-value failed" }
}
Remove-Item -Force -ErrorAction SilentlyContinue $secretPath

Set-AwsStateValue 'IamRoleName' $roleName
Set-AwsStateValue 'InstanceProfileName' $profileName
Set-AwsStateValue 'SecretName' $secretName
Set-AwsStateValue 'SecretArn' $secretArn
Write-Output "IAM Role=$roleName, InstanceProfile=$profileName, Secret=$secretName"
