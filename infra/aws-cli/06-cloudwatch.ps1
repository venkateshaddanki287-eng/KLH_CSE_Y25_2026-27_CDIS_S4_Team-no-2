param([switch]$DryRun)
. "$PSScriptRoot\config.ps1"

$c = $script:AwsCfg
$prefix = "$($c.ProjectName)-$($c.Environment)"
$backendLogGroup = "/$($c.ProjectName)/backend"
$frontendLogGroup = "/$($c.ProjectName)/frontend"
$dashboardName = 'CloudSpace-MultiTenant-SaaS'

Write-Output "=== Step 06: CloudWatch Log Groups, Tenant Metric Filters, Dashboard & Alarms ($prefix) ==="
if ($DryRun) {
  Write-Output "[DRY RUN] Log Groups: $backendLogGroup, $frontendLogGroup (retention=$($c.LogRetentionDays)d)"
  Write-Output "[DRY RUN] Metric Filters: Http5xxLogCount, AuthFailureCount (+ EMF TenantMutationCount, RequestLatencyMs, ErrorCount)"
  Write-Output "[DRY RUN] Dashboard: $dashboardName (tenant activity, performance, request distribution, CPU/RDS utilization, ASG scaling)"
  Write-Output "[DRY RUN] Alarms: HighEC2CPU, AlbTarget5xx, UnhealthyHosts, HighResponseTime, HighRdsCpu, LowRdsStorage"
  exit 0
}

$null = Assert-AwsCliReady
$state = Get-AwsState

# 1. Log Groups + retention
foreach ($lg in @($backendLogGroup, $frontendLogGroup)) {
  $null = Invoke-AwsOptional @('logs', 'create-log-group', '--log-group-name', $lg, '--region', $c.Region)
  aws logs put-retention-policy --log-group-name $lg --retention-in-days $c.LogRetentionDays --region $c.Region | Out-Null
}

# 2. Metric Filters for tenant activity & backend errors
$filters = @(
  @{ Name = 'Http5xxLogCount'; Pattern = '{ $.status >= 500 }'; Metric = 'BackendHttp5xx' },
  @{ Name = 'AuthFailureCount'; Pattern = '{ $.status = 401 || $.status = 403 }'; Metric = 'AuthDeniedCount' }
)
foreach ($f in $filters) {
  $transJson = @(
    @{
      metricName      = $f.Metric
      metricNamespace = $c.CwNamespace
      metricValue     = '1'
    }
  ) | ConvertTo-Json -Depth 3
  if ($transJson -notmatch '^\[') { $transJson = "[$transJson]" }
  $filterPath = Join-Path $env:TEMP "$prefix-mf-$($f.Name).json"
  Set-Content -Path $filterPath -Value $transJson -Encoding ASCII
  aws logs put-metric-filter --log-group-name $backendLogGroup --filter-name $f.Name --filter-pattern $f.Pattern --metric-transformations "file://$filterPath" --region $c.Region | Out-Null
  Remove-Item -Force -ErrorAction SilentlyContinue $filterPath
}

# 3. CloudWatch Dashboard covering all 5 Project 61 monitoring pillars
$albDim = ($state.AlbArn -split 'loadbalancer/')[1]
$tgDim = 'targetgroup/' + ($state.TargetGroupArn -split 'targetgroup/')[1]
$asgName = $state.AsgName
$rdsId = $state.RdsIdentifier
$ns = $c.CwNamespace

$dashboard = @{
  widgets = @(
    @{
      type = 'metric'; x = 0; y = 0; width = 12; height = 6
      properties = @{
        title = 'Tenant Activity (Mutations & Request Count)'
        region = $c.Region; period = 60; stat = 'Sum'
        metrics = @(
          @($ns, 'TenantMutationCount', 'Environment', $c.Environment),
          @($ns, 'RequestCount', 'Environment', $c.Environment)
        )
      }
    },
    @{
      type = 'metric'; x = 12; y = 0; width = 12; height = 6
      properties = @{
        title = 'Application Performance (Latency ms / ALB Response Time)'
        region = $c.Region; period = 60
        metrics = @(
          @($ns, 'RequestLatencyMs', 'Environment', $c.Environment, @{ stat = 'Average' }),
          @($ns, 'RequestLatencyMs', 'Environment', $c.Environment, @{ stat = 'p95' }),
          @('AWS/ApplicationELB', 'TargetResponseTime', 'LoadBalancer', $albDim, 'TargetGroup', $tgDim, @{ stat = 'Average' })
        )
      }
    },
    @{
      type = 'metric'; x = 0; y = 6; width = 12; height = 6
      properties = @{
        title = 'Request Distribution & HTTP Status Codes'
        region = $c.Region; period = 60; stat = 'Sum'
        metrics = @(
          @('AWS/ApplicationELB', 'RequestCount', 'LoadBalancer', $albDim),
          @('AWS/ApplicationELB', 'HTTPCode_Target_2XX_Count', 'LoadBalancer', $albDim, 'TargetGroup', $tgDim),
          @('AWS/ApplicationELB', 'HTTPCode_Target_4XX_Count', 'LoadBalancer', $albDim, 'TargetGroup', $tgDim),
          @('AWS/ApplicationELB', 'HTTPCode_Target_5XX_Count', 'LoadBalancer', $albDim, 'TargetGroup', $tgDim)
        )
      }
    },
    @{
      type = 'metric'; x = 12; y = 6; width = 12; height = 6
      properties = @{
        title = 'Resource Utilization (EC2 ASG CPU, RDS CPU & Connections)'
        region = $c.Region; period = 60; stat = 'Average'
        metrics = @(
          @('AWS/EC2', 'CPUUtilization', 'AutoScalingGroupName', $asgName),
          @('AWS/RDS', 'CPUUtilization', 'DBInstanceIdentifier', $rdsId),
          @('AWS/RDS', 'DatabaseConnections', 'DBInstanceIdentifier', $rdsId)
        )
      }
    },
    @{
      type = 'metric'; x = 0; y = 12; width = 24; height = 6
      properties = @{
        title = 'Auto Scaling Behavior (Desired, In-Service, Pending, Terminating)'
        region = $c.Region; period = 60; stat = 'Average'
        metrics = @(
          @('AWS/AutoScaling', 'GroupDesiredCapacity', 'AutoScalingGroupName', $asgName),
          @('AWS/AutoScaling', 'GroupInServiceInstances', 'AutoScalingGroupName', $asgName),
          @('AWS/AutoScaling', 'GroupPendingInstances', 'AutoScalingGroupName', $asgName),
          @('AWS/AutoScaling', 'GroupTerminatingInstances', 'AutoScalingGroupName', $asgName)
        )
      }
    }
  )
} | ConvertTo-Json -Depth 10

$dashPath = Join-Path $env:TEMP "$prefix-cw-dash.json"
Set-Content -Path $dashPath -Value $dashboard -Encoding ASCII
aws cloudwatch put-dashboard --dashboard-name $dashboardName --dashboard-body "file://$dashPath" --region $c.Region | Out-Null
Remove-Item -Force -ErrorAction SilentlyContinue $dashPath

# 4. Operational Alarms
aws cloudwatch put-metric-alarm --alarm-name "$prefix-high-ec2-cpu" --namespace 'AWS/EC2' --metric-name 'CPUUtilization' --dimensions "Name=AutoScalingGroupName,Value=$asgName" --statistic Average --period 300 --evaluation-periods 2 --threshold 75 --comparison-operator GreaterThanThreshold --region $c.Region | Out-Null
aws cloudwatch put-metric-alarm --alarm-name "$prefix-alb-5xx" --namespace 'AWS/ApplicationELB' --metric-name 'HTTPCode_Target_5XX_Count' --dimensions "Name=LoadBalancer,Value=$albDim" "Name=TargetGroup,Value=$tgDim" --statistic Sum --period 60 --evaluation-periods 2 --threshold 5 --comparison-operator GreaterThanOrEqualToThreshold --region $c.Region | Out-Null
aws cloudwatch put-metric-alarm --alarm-name "$prefix-unhealthy-hosts" --namespace 'AWS/ApplicationELB' --metric-name 'UnHealthyHostCount' --dimensions "Name=LoadBalancer,Value=$albDim" "Name=TargetGroup,Value=$tgDim" --statistic Maximum --period 60 --evaluation-periods 2 --threshold 1 --comparison-operator GreaterThanOrEqualToThreshold --region $c.Region | Out-Null
aws cloudwatch put-metric-alarm --alarm-name "$prefix-high-latency" --namespace 'AWS/ApplicationELB' --metric-name 'TargetResponseTime' --dimensions "Name=LoadBalancer,Value=$albDim" "Name=TargetGroup,Value=$tgDim" --statistic Average --period 300 --evaluation-periods 2 --threshold 1.0 --comparison-operator GreaterThanThreshold --region $c.Region | Out-Null
aws cloudwatch put-metric-alarm --alarm-name "$prefix-high-rds-cpu" --namespace 'AWS/RDS' --metric-name 'CPUUtilization' --dimensions "Name=DBInstanceIdentifier,Value=$rdsId" --statistic Average --period 300 --evaluation-periods 2 --threshold 80 --comparison-operator GreaterThanThreshold --region $c.Region | Out-Null
aws cloudwatch put-metric-alarm --alarm-name "$prefix-low-rds-storage" --namespace 'AWS/RDS' --metric-name 'FreeStorageSpace' --dimensions "Name=DBInstanceIdentifier,Value=$rdsId" --statistic Average --period 300 --evaluation-periods 1 --threshold 2147483648 --comparison-operator LessThanThreshold --region $c.Region | Out-Null

Set-AwsStateValue 'CloudWatchDashboard' $dashboardName
Write-Output "CloudWatch Dashboard=$dashboardName and 6 alarms configured."
