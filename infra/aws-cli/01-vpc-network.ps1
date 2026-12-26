param([switch]$DryRun)
. "$PSScriptRoot\config.ps1"

$c = $script:AwsCfg
$prefix = "$($c.ProjectName)-$($c.Environment)"

Write-Output "=== Step 01: VPC Networking, Subnet Segmentation & Security Groups ($prefix) ==="
if ($DryRun) {
  Write-Output "[DRY RUN] VPC: $($c.VpcCidr) in $($c.Region)"
  Write-Output "[DRY RUN] Public Subnets:  $($c.PublicSubnetACidr) (AZ-a), $($c.PublicSubnetBCidr) (AZ-b)"
  Write-Output "[DRY RUN] Private App:     $($c.AppSubnetACidr) (AZ-a), $($c.AppSubnetBCidr) (AZ-b)"
  Write-Output "[DRY RUN] Private DB:      $($c.DbSubnetACidr) (AZ-a), $($c.DbSubnetBCidr) (AZ-b)"
  Write-Output "[DRY RUN] IGW + NAT Gateway + S3 VPC Gateway Endpoint + SGs (alb-sg -> ec2-sg -> rds-sg)"
  exit 0
}

$null = Assert-AwsCliReady
$azs = (Invoke-AwsJson @('ec2', 'describe-availability-zones', '--filters', 'Name=state,Values=available')).AvailabilityZones
$azA = $azs[0].ZoneName
$azB = $azs[1].ZoneName

# 1. VPC
$vpcId = (Invoke-AwsJson @('ec2', 'create-vpc', '--cidr-block', $c.VpcCidr, '--tag-specifications', "ResourceType=vpc,Tags=[{Key=Name,Value=$prefix-vpc},{Key=Project,Value=$($c.ProjectName)}]")).Vpc.VpcId
aws ec2 modify-vpc-attribute --vpc-id $vpcId --enable-dns-support Value=true --region $c.Region | Out-Null
aws ec2 modify-vpc-attribute --vpc-id $vpcId --enable-dns-hostnames Value=true --region $c.Region | Out-Null
Set-AwsStateValue 'VpcId' $vpcId

function New-TaggedSubnet($cidr, $az, $name, $public = $false) {
  $subId = (Invoke-AwsJson @('ec2', 'create-subnet', '--vpc-id', $vpcId, '--cidr-block', $cidr, '--availability-zone', $az, '--tag-specifications', "ResourceType=subnet,Tags=[{Key=Name,Value=$name},{Key=Project,Value=$($c.ProjectName)}]")).Subnet.SubnetId
  if ($public) {
    aws ec2 modify-subnet-attribute --subnet-id $subId --map-public-ip-on-launch --region $c.Region | Out-Null
  }
  return $subId
}

# 2. Subnets across 2 AZs
$pubA = New-TaggedSubnet $c.PublicSubnetACidr $azA "$prefix-public-a" $true
$pubB = New-TaggedSubnet $c.PublicSubnetBCidr $azB "$prefix-public-b" $true
$appA = New-TaggedSubnet $c.AppSubnetACidr    $azA "$prefix-private-app-a"
$appB = New-TaggedSubnet $c.AppSubnetBCidr    $azB "$prefix-private-app-b"
$dbA  = New-TaggedSubnet $c.DbSubnetACidr     $azA "$prefix-private-db-a"
$dbB  = New-TaggedSubnet $c.DbSubnetBCidr     $azB "$prefix-private-db-b"

Set-AwsStateValue 'PublicSubnets' @($pubA, $pubB)
Set-AwsStateValue 'AppSubnets' @($appA, $appB)
Set-AwsStateValue 'DbSubnets' @($dbA, $dbB)

# 3. Internet Gateway & NAT Gateway
$igwId = (Invoke-AwsJson @('ec2', 'create-internet-gateway', '--tag-specifications', "ResourceType=internet-gateway,Tags=[{Key=Name,Value=$prefix-igw},{Key=Project,Value=$($c.ProjectName)}]")).InternetGateway.InternetGatewayId
aws ec2 attach-internet-gateway --vpc-id $vpcId --internet-gateway-id $igwId --region $c.Region | Out-Null
Set-AwsStateValue 'IgwId' $igwId

$eipAlloc = (Invoke-AwsJson @('ec2', 'allocate-address', '--domain', 'vpc', '--tag-specifications', "ResourceType=elastic-ip,Tags=[{Key=Name,Value=$prefix-nat-eip}]")).AllocationId
$natId = (Invoke-AwsJson @('ec2', 'create-nat-gateway', '--subnet-id', $pubA, '--allocation-id', $eipAlloc, '--tag-specifications', "ResourceType=natgateway,Tags=[{Key=Name,Value=$prefix-nat}]")).NatGateway.NatGatewayId
aws ec2 wait nat-gateway-available --nat-gateway-ids $natId --region $c.Region
Set-AwsStateValue 'NatEipAllocId' $eipAlloc
Set-AwsStateValue 'NatGatewayId' $natId

# 4. Route Tables
$rtPub = (Invoke-AwsJson @('ec2', 'create-route-table', '--vpc-id', $vpcId, '--tag-specifications', "ResourceType=route-table,Tags=[{Key=Name,Value=$prefix-rt-public}]")).RouteTable.RouteTableId
aws ec2 create-route --route-table-id $rtPub --destination-cidr-block '0.0.0.0/0' --gateway-id $igwId --region $c.Region | Out-Null
aws ec2 associate-route-table --route-table-id $rtPub --subnet-id $pubA --region $c.Region | Out-Null
aws ec2 associate-route-table --route-table-id $rtPub --subnet-id $pubB --region $c.Region | Out-Null

$rtApp = (Invoke-AwsJson @('ec2', 'create-route-table', '--vpc-id', $vpcId, '--tag-specifications', "ResourceType=route-table,Tags=[{Key=Name,Value=$prefix-rt-private-app}]")).RouteTable.RouteTableId
aws ec2 create-route --route-table-id $rtApp --destination-cidr-block '0.0.0.0/0' --nat-gateway-id $natId --region $c.Region | Out-Null
aws ec2 associate-route-table --route-table-id $rtApp --subnet-id $appA --region $c.Region | Out-Null
aws ec2 associate-route-table --route-table-id $rtApp --subnet-id $appB --region $c.Region | Out-Null

# Private DB route table has local VPC routes only (no internet egress).
$rtDb = (Invoke-AwsJson @('ec2', 'create-route-table', '--vpc-id', $vpcId, '--tag-specifications', "ResourceType=route-table,Tags=[{Key=Name,Value=$prefix-rt-private-db}]")).RouteTable.RouteTableId
aws ec2 associate-route-table --route-table-id $rtDb --subnet-id $dbA --region $c.Region | Out-Null
aws ec2 associate-route-table --route-table-id $rtDb --subnet-id $dbB --region $c.Region | Out-Null

Set-AwsStateValue 'RouteTables' @{ Public = $rtPub; App = $rtApp; Db = $rtDb }

# 5. VPC Gateway Endpoint for Amazon S3 (keeps tenant document traffic inside AWS backbone)
$s3Vpce = (Invoke-AwsJson @('ec2', 'create-vpc-endpoint', '--vpc-id', $vpcId, '--service-name', "com.amazonaws.$($c.Region).s3", '--vpc-endpoint-type', 'Gateway', '--route-table-ids', $rtApp)).VpcEndpoint.VpcEndpointId
Set-AwsStateValue 'S3VpcEndpointId' $s3Vpce

# 6. Security Groups (least privilege: Internet -> ALB -> EC2 -> RDS; no SSH 22 exposed)
$albSg = (Invoke-AwsJson @('ec2', 'create-security-group', '--group-name', "$prefix-alb-sg", '--description', 'Public ALB ingress 80/443', '--vpc-id', $vpcId)).GroupId
$ec2Sg = (Invoke-AwsJson @('ec2', 'create-security-group', '--group-name', "$prefix-ec2-sg", '--description', 'Private EC2 containers (ALB only)', '--vpc-id', $vpcId)).GroupId
$rdsSg = (Invoke-AwsJson @('ec2', 'create-security-group', '--group-name', "$prefix-rds-sg", '--description', 'Private RDS MySQL (EC2 only)', '--vpc-id', $vpcId)).GroupId

aws ec2 authorize-security-group-ingress --group-id $albSg --protocol tcp --port 80 --cidr '0.0.0.0/0' --region $c.Region | Out-Null
aws ec2 authorize-security-group-ingress --group-id $albSg --protocol tcp --port 443 --cidr '0.0.0.0/0' --region $c.Region | Out-Null
aws ec2 authorize-security-group-ingress --group-id $ec2Sg --protocol tcp --port 80 --source-group $albSg --region $c.Region | Out-Null
aws ec2 authorize-security-group-ingress --group-id $rdsSg --protocol tcp --port 3306 --source-group $ec2Sg --region $c.Region | Out-Null

Set-AwsStateValue 'SecurityGroups' @{ Alb = $albSg; Ec2 = $ec2Sg; Rds = $rdsSg }
Write-Output "VPC networking ready: VPC=$vpcId ALB_SG=$albSg EC2_SG=$ec2Sg RDS_SG=$rdsSg"
