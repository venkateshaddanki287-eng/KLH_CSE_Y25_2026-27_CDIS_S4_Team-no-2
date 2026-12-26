# Shared configuration and state helpers for CloudSpace AWS CLI deployment scripts.
# All values can be overridden with environment variables before invoking deploy-all.ps1.

$ErrorActionPreference = 'Stop'

$script:AwsCfg = [ordered]@{
  ProjectName       = if ($env:CS_PROJECT) { $env:CS_PROJECT } else { 'cloudspace' }
  Environment       = if ($env:CS_ENV) { $env:CS_ENV } else { 'prod' }
  Region            = if ($env:AWS_REGION) { $env:AWS_REGION } else { 'ap-south-1' }

  # VPC & CIDR Allocation (non-overlapping /24 subnets across 2 Availability Zones)
  VpcCidr           = '10.0.0.0/16'
  PublicSubnetACidr = '10.0.1.0/24'   # ALB + NAT Gateway (AZ-a)
  PublicSubnetBCidr = '10.0.2.0/24'   # ALB (AZ-b)
  AppSubnetACidr    = '10.0.11.0/24'  # EC2 Auto Scaling (AZ-a)
  AppSubnetBCidr    = '10.0.12.0/24'  # EC2 Auto Scaling (AZ-b)
  DbSubnetACidr     = '10.0.21.0/24'  # RDS MySQL (AZ-a)
  DbSubnetBCidr     = '10.0.22.0/24'  # RDS MySQL (AZ-b)

  # Compute & Scaling (defaults to Free Tier friendly t3.micro; override CS_INSTANCE_TYPE=t3.small for larger workloads)
  InstanceType      = if ($env:CS_INSTANCE_TYPE) { $env:CS_INSTANCE_TYPE } else { 't3.micro' }
  AsgMin            = if ($env:CS_ASG_MIN) { [int]$env:CS_ASG_MIN } else { 2 }
  AsgDesired        = if ($env:CS_ASG_DESIRED) { [int]$env:CS_ASG_DESIRED } else { 2 }
  AsgMax            = if ($env:CS_ASG_MAX) { [int]$env:CS_ASG_MAX } else { 4 }
  TargetCpuPercent  = 60
  TargetReqPerHost  = 500

  # Database (Amazon RDS MySQL 8.4)
  DbInstanceClass   = if ($env:CS_DB_CLASS) { $env:CS_DB_CLASS } else { 'db.t3.micro' }
  DbAllocatedGb     = 20
  DbEngineVersion   = '8.4.9'
  DbName            = 'cloudspace'
  DbMasterUser      = 'cloudspace_admin'
  DbMultiAz         = ($env:CS_DB_MULTIAZ -eq 'true')

  # CloudWatch
  LogRetentionDays  = 14
  CwNamespace       = 'CloudSpace/SaaS'
}

$script:StateFile = Join-Path $PSScriptRoot 'aws-state.json'

function Get-AwsState {
  if (Test-Path $script:StateFile) {
    return (Get-Content $script:StateFile -Raw | ConvertFrom-Json)
  }
  return [PSCustomObject]@{}
}

function Set-AwsStateValue {
  param([string]$Key, [object]$Value)
  $state = Get-AwsState
  if ($state.PSObject.Properties.Name -contains $Key) {
    $state.$Key = $Value
  } else {
    $state | Add-Member -NotePropertyName $Key -NotePropertyValue $Value
  }
  $state | ConvertTo-Json -Depth 6 | Set-Content -Path $script:StateFile -Encoding UTF8
}

function Assert-AwsCliReady {
  if (-not (Get-Command aws -ErrorAction SilentlyContinue)) {
    $fallback = "$env:LOCALAPPDATA\Programs\Amazon\AWSCLIV2"
    if (Test-Path "$fallback\aws.exe") {
      $env:PATH = "$fallback;$env:PATH"
    } else {
      throw "AWS CLI ('aws') not found in PATH. Restart your terminal after installation or add it to PATH."
    }
  }
  $identity = aws sts get-caller-identity --output json 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "AWS credentials are not configured. Run 'aws configure' (or set AWS_PROFILE / SSO) first.`n$identity"
  }
  $parsed = $identity | ConvertFrom-Json
  Set-AwsStateValue -Key 'AccountId' -Value $parsed.Account
  Set-AwsStateValue -Key 'Region' -Value $script:AwsCfg.Region
  return $parsed
}

function Invoke-AwsJson {
  param([string[]]$CliArgs)
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = & aws @CliArgs --region $script:AwsCfg.Region --output json 2>&1
    $rc = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prev
  }
  if ($rc -ne 0) {
    $safeArgs = @()
    for ($i = 0; $i -lt $CliArgs.Count; $i++) {
      if ($i -gt 0 -and $CliArgs[$i - 1] -eq '--master-user-password') {
        $safeArgs += '[REDACTED]'
      } else {
        $safeArgs += $CliArgs[$i]
      }
    }
    throw "aws $($safeArgs -join ' ') failed with exit code $rc`n$output"
  }
  $joined = ($output | Where-Object { $_ -is [string] }) -join "`n"
  if ([string]::IsNullOrWhiteSpace($joined)) { return $null }
  return ($joined | ConvertFrom-Json)
}

function Invoke-AwsOptional {
  param([string[]]$CliArgs)
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = & aws @CliArgs 2>&1
    return [PSCustomObject]@{ ExitCode = $LASTEXITCODE; Output = ($output | Out-String).Trim() }
  } finally {
    $ErrorActionPreference = $prev
  }
}

function Get-CommonTagSpec {
  return "Key=Project,Value=$($script:AwsCfg.ProjectName) Key=Environment,Value=$($script:AwsCfg.Environment) Key=ManagedBy,Value=aws-cli"
}
