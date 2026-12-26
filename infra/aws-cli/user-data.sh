#!/bin/bash
set -euo pipefail

# CloudSpace EC2 bootstrap script (Amazon Linux 2023)
# Placeholders __REGION__, __SECRET_NAME__, __RDS_ENDPOINT__, __S3_BUCKET__,
# __BACKEND_IMAGE__, __FRONTEND_IMAGE__, __LOG_GROUP_BACKEND__, __LOG_GROUP_FRONTEND__,
# __CW_NAMESPACE__, __ENVIRONMENT__ are rendered by 05-alb-and-asg.ps1.

REGION="__REGION__"
SECRET_NAME="__SECRET_NAME__"
RDS_ENDPOINT="__RDS_ENDPOINT__"
S3_BUCKET="__S3_BUCKET__"
BACKEND_IMAGE="__BACKEND_IMAGE__"
FRONTEND_IMAGE="__FRONTEND_IMAGE__"
LOG_GROUP_BACKEND="__LOG_GROUP_BACKEND__"
LOG_GROUP_FRONTEND="__LOG_GROUP_FRONTEND__"
CW_NAMESPACE="__CW_NAMESPACE__"
ENVIRONMENT="__ENVIRONMENT__"

dnf update -y
dnf install -y docker jq amazon-cloudwatch-agent
command -v aws >/dev/null 2>&1 || dnf install -y aws-cli
systemctl enable --now docker

# Fetch EC2 instance identity via IMDSv2 for load distribution and CloudWatch dimensions
IMDS_TOKEN=$(curl -sS -X PUT "http://169.254.169.254/latest/api/token" -H "X-aws-ec2-metadata-token-ttl-seconds: 21600")
INSTANCE_ID=$(curl -sS -H "X-aws-ec2-metadata-token: $IMDS_TOKEN" http://169.254.169.254/latest/meta-data/instance-id)
AZ=$(curl -sS -H "X-aws-ec2-metadata-token: $IMDS_TOKEN" http://169.254.169.254/latest/meta-data/placement/availability-zone)

# Pull runtime credentials securely from AWS Secrets Manager
SECRET_JSON=$(aws secretsmanager get-secret-value --region "$REGION" --secret-id "$SECRET_NAME" --query SecretString --output text)
DB_NAME=$(echo "$SECRET_JSON" | jq -r '.MYSQL_DATABASE')
DB_USER=$(echo "$SECRET_JSON" | jq -r '.MYSQL_USER')
DB_PASS=$(echo "$SECRET_JSON" | jq -r '.MYSQL_PASSWORD')
ENABLE_DEMO_AUTH=$(echo "$SECRET_JSON" | jq -r '.ENABLE_DEMO_AUTH // "false"')
AUTO_SEED=$(echo "$SECRET_JSON" | jq -r '.AUTO_SEED // "false"')

# Authenticate to ECR and pull containers
REGISTRY=$(echo "$BACKEND_IMAGE" | cut -d'/' -f1)
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$REGISTRY"
docker pull "$BACKEND_IMAGE"
docker pull "$FRONTEND_IMAGE"

docker network create cloudspace-net || true

docker rm -f backend frontend || true

docker run -d --name backend --restart unless-stopped \
  --network cloudspace-net \
  --log-driver=awslogs \
  --log-opt awslogs-region="$REGION" \
  --log-opt awslogs-group="$LOG_GROUP_BACKEND" \
  --log-opt awslogs-stream="$INSTANCE_ID" \
  --log-opt awslogs-create-group=true \
  -e NODE_ENV=production \
  -e PORT=4000 \
  -e DB_CLIENT=mysql \
  -e MYSQL_HOST="$RDS_ENDPOINT" \
  -e MYSQL_PORT=3306 \
  -e MYSQL_DATABASE="$DB_NAME" \
  -e MYSQL_USER="$DB_USER" \
  -e MYSQL_PASSWORD="$DB_PASS" \
  -e MYSQL_SSL=true \
  -e MYSQL_SSL_CA=/etc/ssl/certs/rds-global-bundle.pem \
  -e ENABLE_DEMO_AUTH="$ENABLE_DEMO_AUTH" \
  -e AUTO_SEED="$AUTO_SEED" \
  -e STORAGE_DRIVER=s3 \
  -e AWS_REGION="$REGION" \
  -e S3_BUCKET="$S3_BUCKET" \
  -e CLOUDWATCH_EMF_ENABLED=true \
  -e CLOUDWATCH_NAMESPACE="$CW_NAMESPACE" \
  -e EC2_INSTANCE_ID="$INSTANCE_ID" \
  -e AWS_AVAILABILITY_ZONE="$AZ" \
  "$BACKEND_IMAGE"

docker run -d --name frontend --restart unless-stopped \
  --network cloudspace-net \
  --log-driver=awslogs \
  --log-opt awslogs-region="$REGION" \
  --log-opt awslogs-group="$LOG_GROUP_FRONTEND" \
  --log-opt awslogs-stream="$INSTANCE_ID" \
  --log-opt awslogs-create-group=true \
  -p 80:80 \
  "$FRONTEND_IMAGE"

# Configure CloudWatch Agent for host CPU, memory, and disk utilization metrics
cat >/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json <<EOF
{
  "metrics": {
    "namespace": "${CW_NAMESPACE}",
    "append_dimensions": {
      "InstanceId": "\${aws:InstanceId}",
      "AutoScalingGroupName": "\${aws:AutoScalingGroupName}"
    },
    "metrics_collected": {
      "mem": { "measurement": ["mem_used_percent"], "metrics_collection_interval": 60 },
      "disk": { "measurement": ["used_percent"], "resources": ["/"], "metrics_collection_interval": 60 }
    }
  }
}
EOF
/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl -a fetch-config -m ec2 -s -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json || true
