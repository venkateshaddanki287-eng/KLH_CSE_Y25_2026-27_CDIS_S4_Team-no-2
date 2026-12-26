param([switch]$Force)
. "$PSScriptRoot\config.ps1"
$ErrorActionPreference = 'Continue'

$c = $script:AwsCfg
$prefix = "$($c.ProjectName)-$($c.Environment)"
$state = Get-AwsState

if (-not $Force) {
  Write-Warning "This will DELETE all CloudSpace AWS resources tracked in aws-state.json ($prefix in $($c.Region)). Re-run with -Force to proceed."
  exit 1
}

$null = Assert-AwsCliReady

# 1. CloudWatch dashboard & alarms
if ($state.CloudWatchDashboard) {
  aws cloudwatch delete-dashboards --dashboard-names $state.CloudWatchDashboard --region $c.Region 2>$null | Out-Null
}
aws cloudwatch delete-alarms --alarm-names "$prefix-high-ec2-cpu" "$prefix-alb-5xx" "$prefix-unhealthy-hosts" "$prefix-high-latency" "$prefix-high-rds-cpu" "$prefix-low-rds-storage" --region $c.Region 2>$null | Out-Null

# 2. Auto Scaling Group & Launch Template
if ($state.AsgName) {
  aws autoscaling delete-auto-scaling-group --auto-scaling-group-name $state.AsgName --force-delete --region $c.Region 2>$null | Out-Null
}
if ($state.LaunchTemplateId) {
  aws ec2 delete-launch-template --launch-template-id $state.LaunchTemplateId --region $c.Region 2>$null | Out-Null
}

# 3. ALB, Listener & Target Group
if ($state.ListenerArn) { aws elbv2 delete-listener --listener-arn $state.ListenerArn --region $c.Region 2>$null | Out-Null }
if ($state.AlbArn) {
  aws elbv2 delete-load-balancer --load-balancer-arn $state.AlbArn --region $c.Region 2>$null | Out-Null
  aws elbv2 wait load-balancers-deleted --load-balancer-arns $state.AlbArn --region $c.Region 2>$null | Out-Null
}
if ($state.TargetGroupArn) { aws elbv2 delete-target-group --target-group-arn $state.TargetGroupArn --region $c.Region 2>$null | Out-Null }

# 4. RDS MySQL instance (skip final snapshot for lab teardown)
if ($state.RdsIdentifier) {
  aws rds delete-db-instance --db-instance-identifier $state.RdsIdentifier --skip-final-snapshot --delete-automated-backups --region $c.Region 2>$null | Out-Null
  aws rds wait db-instance-deleted --db-instance-identifier $state.RdsIdentifier --region $c.Region 2>$null | Out-Null
}
if ($state.RdsSubnetGroup) { aws rds delete-db-subnet-group --db-subnet-group-name $state.RdsSubnetGroup --region $c.Region 2>$null | Out-Null }

# 5. S3 bucket (delete all object versions & delete markers, then remove) & ECR repositories
if ($state.S3BucketName) {
  $versionsRaw = (Invoke-AwsOptional @('s3api', 'list-object-versions', '--bucket', $state.S3BucketName, '--query', '{Objects: Versions[].{Key:Key,VersionId:VersionId}}', '--output', 'json', '--region', $c.Region)).Output
  if ($versionsRaw -and $versionsRaw.StartsWith('{')) {
    $vObj = $versionsRaw | ConvertFrom-Json
    if ($vObj.Objects -and $vObj.Objects.Count -gt 0) {
      $vPath = Join-Path $env:TEMP "$prefix-s3-versions.json"
      [System.IO.File]::WriteAllText($vPath, $versionsRaw, [System.Text.UTF8Encoding]::new($false))
      $null = Invoke-AwsOptional @('s3api', 'delete-objects', '--bucket', $state.S3BucketName, '--delete', "file://$vPath", '--region', $c.Region)
      Remove-Item -Force -ErrorAction SilentlyContinue $vPath
    }
  }
  $markersRaw = (Invoke-AwsOptional @('s3api', 'list-object-versions', '--bucket', $state.S3BucketName, '--query', '{Objects: DeleteMarkers[].{Key:Key,VersionId:VersionId}}', '--output', 'json', '--region', $c.Region)).Output
  if ($markersRaw -and $markersRaw.StartsWith('{')) {
    $mObj = $markersRaw | ConvertFrom-Json
    if ($mObj.Objects -and $mObj.Objects.Count -gt 0) {
      $mPath = Join-Path $env:TEMP "$prefix-s3-markers.json"
      [System.IO.File]::WriteAllText($mPath, $markersRaw, [System.Text.UTF8Encoding]::new($false))
      $null = Invoke-AwsOptional @('s3api', 'delete-objects', '--bucket', $state.S3BucketName, '--delete', "file://$mPath", '--region', $c.Region)
      Remove-Item -Force -ErrorAction SilentlyContinue $mPath
    }
  }
  $null = Invoke-AwsOptional @('s3', 'rb', "s3://$($state.S3BucketName)", '--force', '--region', $c.Region)
}
if ($state.EcrRepositories) {
  foreach ($repo in $state.EcrRepositories) {
    aws ecr delete-repository --repository-name $repo --force --region $c.Region 2>$null | Out-Null
  }
}

# 6. Secrets Manager & IAM
if ($state.SecretName) {
  aws secretsmanager delete-secret --secret-id $state.SecretName --force-delete-without-recovery --region $c.Region 2>$null | Out-Null
}
if ($state.InstanceProfileName -and $state.IamRoleName) {
  aws iam remove-role-from-instance-profile --instance-profile-name $state.InstanceProfileName --role-name $state.IamRoleName 2>$null | Out-Null
  aws iam delete-instance-profile --instance-profile-name $state.InstanceProfileName 2>$null | Out-Null
  aws iam delete-role-policy --role-name $state.IamRoleName --policy-name "$prefix-app-policy" 2>$null | Out-Null
  aws iam detach-role-policy --role-name $state.IamRoleName --policy-arn 'arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore' 2>$null | Out-Null
  aws iam detach-role-policy --role-name $state.IamRoleName --policy-arn 'arn:aws:iam::aws:policy/CloudWatchAgentServerPolicy' 2>$null | Out-Null
  aws iam delete-role --role-name $state.IamRoleName 2>$null | Out-Null
}

# 7. VPC Endpoint, NAT GW, EIP, IGW, Security Groups, Subnets, Route Tables, VPC
if ($state.S3VpcEndpointId) { aws ec2 delete-vpc-endpoints --vpc-endpoint-ids $state.S3VpcEndpointId --region $c.Region 2>$null | Out-Null }
if ($state.NatGatewayId) {
  aws ec2 delete-nat-gateway --nat-gateway-id $state.NatGatewayId --region $c.Region 2>$null | Out-Null
  aws ec2 wait nat-gateway-deleted --nat-gateway-ids $state.NatGatewayId --region $c.Region 2>$null | Out-Null
}
if ($state.NatEipAllocId) { aws ec2 release-address --allocation-id $state.NatEipAllocId --region $c.Region 2>$null | Out-Null }
if ($state.IgwId -and $state.VpcId) {
  aws ec2 detach-internet-gateway --internet-gateway-id $state.IgwId --vpc-id $state.VpcId --region $c.Region 2>$null | Out-Null
  aws ec2 delete-internet-gateway --internet-gateway-id $state.IgwId --region $c.Region 2>$null | Out-Null
}
if ($state.SecurityGroups) {
  foreach ($sg in @($state.SecurityGroups.Rds, $state.SecurityGroups.Ec2, $state.SecurityGroups.Alb)) {
    if ($sg) { aws ec2 delete-security-group --group-id $sg --region $c.Region 2>$null | Out-Null }
  }
}
if ($state.PublicSubnets -or $state.AppSubnets -or $state.DbSubnets) {
  foreach ($sub in (@($state.PublicSubnets) + @($state.AppSubnets) + @($state.DbSubnets))) {
    if ($sub) { aws ec2 delete-subnet --subnet-id $sub --region $c.Region 2>$null | Out-Null }
  }
}
if ($state.RouteTables) {
  foreach ($rt in @($state.RouteTables.Public, $state.RouteTables.App, $state.RouteTables.Db)) {
    if ($rt) { aws ec2 delete-route-table --route-table-id $rt --region $c.Region 2>$null | Out-Null }
  }
}
if ($state.VpcId) { aws ec2 delete-vpc --vpc-id $state.VpcId --region $c.Region 2>$null | Out-Null }

Write-Output "Teardown complete. Review aws console to confirm no residual NAT/EIP/RDS charges."
