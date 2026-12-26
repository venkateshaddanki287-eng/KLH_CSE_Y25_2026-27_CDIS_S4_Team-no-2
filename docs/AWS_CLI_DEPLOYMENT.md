# AWS CLI Deployment Guide (CloudSpace)

All AWS provisioning scripts live in `infra/aws-cli/` and use **AWS CLI v2** (already installed locally). Nothing is provisioned until you configure AWS credentials and execute the scripts without `-DryRun`.

## 1. Configure AWS CLI Credentials
```powershell
aws configure
# Enter your IAM Access Key ID, Secret Access Key, region (default: ap-south-1), output: json
aws sts get-caller-identity
```

## 2. Preview the Full Plan (Zero Cost / No API Calls)
```powershell
.\infra\aws-cli\deploy-all.ps1 -DryRun
```

## 3. Deploy End-to-End via AWS CLI
Ensure Docker Desktop is running (for Step 04 ECR image build/push), then run:
```powershell
.\infra\aws-cli\deploy-all.ps1
```
You can also run steps individually:
1. `01-vpc-network.ps1` — VPC (`10.0.0.0/16`), 6 subnets across 2 AZs, IGW, NAT Gateway, route tables, S3 VPC endpoint, Security Groups.
2. `02-iam-and-secrets.ps1` — Least-privilege EC2 IAM Role, Instance Profile, Secrets Manager secret.
3. `03-rds-and-s3.ps1` — Private encrypted RDS MySQL 8.4 + private versioned S3 bucket.
4. `04-ecr-and-docker.ps1` — ECR repos + Docker build & push (`backend` & `frontend`).
5. `05-alb-and-asg.ps1` — ALB, target group (`/api/v1/health`), Launch Template (AL2023 + Docker + CloudWatch Agent), Auto Scaling Group (2–4 nodes).
6. `06-cloudwatch.ps1` — Log groups, metric filters, `CloudSpace-MultiTenant-SaaS` dashboard, 6 operational alarms.

> **Production hardening**: Enable HTTPS by issuing an ACM certificate for your domain and adding a port `443` listener on the ALB redirecting HTTP `80` → HTTPS `443`. Set `CS_DB_MULTIAZ=true` for Multi-AZ RDS failover.

## 4. Verify Load Distribution & Scaling
```powershell
# Confirm ALB distributes across EC2 instanceIds / AZs
1..10 | ForEach-Object { (Invoke-RestMethod "http://<ALB_DNS>/api/v1/health").instanceId }
```

## 5. Teardown (Avoid Ongoing AWS Charges)
```powershell
.\infra\aws-cli\teardown-all.ps1 -Force
```
