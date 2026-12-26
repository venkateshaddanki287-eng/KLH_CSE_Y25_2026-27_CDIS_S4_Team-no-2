param([switch]$DryRun)
. "$PSScriptRoot\config.ps1"

$c = $script:AwsCfg
$prefix = "$($c.ProjectName)-$($c.Environment)"
$albName = "$prefix-alb"
$tgName = "$prefix-tg"
$ltName = "$prefix-lt"
$asgName = "$prefix-asg"

Write-Output "=== Step 05: Application Load Balancer, Launch Template & EC2 Auto Scaling ($prefix) ==="
if ($DryRun) {
  Write-Output "[DRY RUN] ALB: $albName (internet-facing, public subnets 10.0.1.0/24 & 10.0.2.0/24)"
  Write-Output "[DRY RUN] Target Group: $tgName (HTTP:80, health check /api/v1/health)"
  Write-Output "[DRY RUN] Launch Template: $ltName ($($c.InstanceType), AL2023, IMDSv2 required, Docker + CloudWatch Agent user-data)"
  Write-Output "[DRY RUN] ASG: $asgName (min=$($c.AsgMin), desired=$($c.AsgDesired), max=$($c.AsgMax), private app subnets, CPU target $($c.TargetCpuPercent)%, ALB req/target $($c.TargetReqPerHost))"
  exit 0
}

$null = Assert-AwsCliReady
$state = Get-AwsState
$pubSubnets = @($state.PublicSubnets)
$appSubnets = @($state.AppSubnets)

# 1. Target Group with /api/v1/health check
$tg = (Invoke-AwsJson @(
  'elbv2', 'create-target-group',
  '--name', $tgName,
  '--protocol', 'HTTP',
  '--port', '80',
  '--vpc-id', $state.VpcId,
  '--target-type', 'instance',
  '--health-check-protocol', 'HTTP',
  '--health-check-path', '/api/v1/health',
  '--health-check-interval-seconds', '30',
  '--health-check-timeout-seconds', '5',
  '--healthy-threshold-count', '2',
  '--unhealthy-threshold-count', '3',
  '--matcher', 'HttpCode=200'
)).TargetGroups[0]
$tgArn = $tg.TargetGroupArn
aws elbv2 modify-target-group-attributes --target-group-arn $tgArn --attributes 'Key=deregistration_delay.timeout_seconds,Value=30' --region $c.Region | Out-Null

# 2. Application Load Balancer
$alb = (Invoke-AwsJson @(
  'elbv2', 'create-load-balancer',
  '--name', $albName,
  '--subnets', $pubSubnets[0], $pubSubnets[1],
  '--security-groups', $state.SecurityGroups.Alb,
  '--scheme', 'internet-facing',
  '--type', 'application',
  '--ip-address-type', 'ipv4'
)).LoadBalancers[0]
$albArn = $alb.LoadBalancerArn
$albDns = $alb.DNSName

$listenerArn = (Invoke-AwsJson @(
  'elbv2', 'create-listener',
  '--load-balancer-arn', $albArn,
  '--protocol', 'HTTP',
  '--port', '80',
  '--default-actions', "Type=forward,TargetGroupArn=$tgArn"
)).Listeners[0].ListenerArn

# 3. Resolve latest Amazon Linux 2023 AMI & render user-data.sh
$amiId = aws ssm get-parameter --name '/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64' --query 'Parameter.Value' --output text --region $c.Region
$userDataRaw = Get-Content (Join-Path $PSScriptRoot 'user-data.sh') -Raw
$userDataRendered = ($userDataRaw -replace "`r`n", "`n") `
  -replace '__REGION__', $c.Region `
  -replace '__SECRET_NAME__', $state.SecretName `
  -replace '__RDS_ENDPOINT__', $state.RdsEndpoint `
  -replace '__S3_BUCKET__', $state.S3BucketName `
  -replace '__BACKEND_IMAGE__', $state.BackendImageUri `
  -replace '__FRONTEND_IMAGE__', $state.FrontendImageUri `
  -replace '__LOG_GROUP_BACKEND__', "/$($c.ProjectName)/backend" `
  -replace '__LOG_GROUP_FRONTEND__', "/$($c.ProjectName)/frontend" `
  -replace '__CW_NAMESPACE__', $c.CwNamespace `
  -replace '__ENVIRONMENT__', $c.Environment
$userDataB64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($userDataRendered))

$ltData = @{
  ImageId               = $amiId
  InstanceType          = $c.InstanceType
  IamInstanceProfile    = @{ Name = $state.InstanceProfileName }
  SecurityGroupIds      = @($state.SecurityGroups.Ec2)
  MetadataOptions       = @{ HttpTokens = 'required'; HttpEndpoint = 'enabled' }
  Monitoring            = @{ Enabled = $true }
  UserData              = $userDataB64
  TagSpecifications     = @(
    @{
      ResourceType = 'instance'
      Tags         = @(
        @{ Key = 'Name'; Value = "$prefix-app-node" },
        @{ Key = 'Project'; Value = $c.ProjectName }
      )
    }
  )
} | ConvertTo-Json -Depth 6
$ltPath = Join-Path $env:TEMP "$prefix-lt.json"
Set-Content -Path $ltPath -Value $ltData -Encoding ASCII
$lt = (Invoke-AwsJson @('ec2', 'create-launch-template', '--launch-template-name', $ltName, '--launch-template-data', "file://$ltPath")).LaunchTemplate
Remove-Item -Force -ErrorAction SilentlyContinue $ltPath

# 4. Auto Scaling Group spanning both private app subnets
$subnetCsv = ($appSubnets -join ',')
aws autoscaling create-auto-scaling-group `
  --auto-scaling-group-name $asgName `
  --launch-template "LaunchTemplateId=$($lt.LaunchTemplateId),Version=`$Latest" `
  --min-size $c.AsgMin `
  --desired-capacity $c.AsgDesired `
  --max-size $c.AsgMax `
  --vpc-zone-identifier $subnetCsv `
  --target-group-arns $tgArn `
  --health-check-type ELB `
  --health-check-grace-period 180 `
  --region $c.Region | Out-Null

# Enable ASG group metrics for CloudWatch scaling behavior monitoring
aws autoscaling enable-metrics-collection --auto-scaling-group-name $asgName --granularity '1Minute' --region $c.Region | Out-Null

# Target-tracking policy #1: CPU utilization
$cpuPolicy = @{
  TargetValue                    = $c.TargetCpuPercent
  PredefinedMetricSpecification  = @{ PredefinedMetricType = 'ASGAverageCPUUtilization' }
} | ConvertTo-Json -Depth 4
$cpuPath = Join-Path $env:TEMP "$prefix-cpu-policy.json"
Set-Content -Path $cpuPath -Value $cpuPolicy -Encoding ASCII
aws autoscaling put-scaling-policy --auto-scaling-group-name $asgName --policy-name "$prefix-cpu-target-tracking" --policy-type 'TargetTrackingScaling' --target-tracking-configuration "file://$cpuPath" --region $c.Region | Out-Null
Remove-Item -Force -ErrorAction SilentlyContinue $cpuPath

# Target-tracking policy #2: ALB Request Count per Target
$albSuffix = ($albArn -split 'loadbalancer/')[1]
$tgSuffix = 'targetgroup/' + ($tgArn -split 'targetgroup/')[1]
$reqPolicy = @{
  TargetValue                   = $c.TargetReqPerHost
  PredefinedMetricSpecification = @{
    PredefinedMetricType = 'ALBRequestCountPerTarget'
    ResourceLabel        = "$albSuffix/$tgSuffix"
  }
} | ConvertTo-Json -Depth 4
$reqPath = Join-Path $env:TEMP "$prefix-req-policy.json"
Set-Content -Path $reqPath -Value $reqPolicy -Encoding ASCII
aws autoscaling put-scaling-policy --auto-scaling-group-name $asgName --policy-name "$prefix-alb-req-target-tracking" --policy-type 'TargetTrackingScaling' --target-tracking-configuration "file://$reqPath" --region $c.Region | Out-Null
Remove-Item -Force -ErrorAction SilentlyContinue $reqPath

Set-AwsStateValue 'AlbArn' $albArn
Set-AwsStateValue 'AlbDns' $albDns
Set-AwsStateValue 'TargetGroupArn' $tgArn
Set-AwsStateValue 'ListenerArn' $listenerArn
Set-AwsStateValue 'LaunchTemplateId' $lt.LaunchTemplateId
Set-AwsStateValue 'AsgName' $asgName
Write-Output "ALB Live URL: http://$albDns (attach an ACM TLS cert on port 443 for HTTPS)"
