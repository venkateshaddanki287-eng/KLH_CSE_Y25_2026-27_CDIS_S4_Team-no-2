# CloudSpace AWS Architecture (Project 61)

## High-Level Topology

```mermaid
flowchart TB
    Users["Users / Organizations (Browser)"] --> ALB["Application Load Balancer\n(Public Subnets, Port 80/443)"]
    subgraph VPC["AWS VPC 10.0.0.0/16 (2 Availability Zones)"]
        subgraph Pub["Public Subnets (10.0.1.0/24, 10.0.2.0/24)"]
            ALB
            NAT["NAT Gateway + EIP (AZ-a)"]
        end
        subgraph App["Private App Subnets (10.0.11.0/24, 10.0.12.0/24)"]
            ASG["EC2 Auto Scaling Group (2-4 nodes)\nDocker: Nginx/React + Node/Express API"]
        end
        subgraph Data["Private DB Subnets (10.0.21.0/24, 10.0.22.0/24)"]
            RDS["Amazon RDS MySQL 8.4\n(Encrypted, Private Only, Automated Backups)"]
        end
        VPCE["S3 VPC Gateway Endpoint"]
    end
    ALB --> ASG
    ASG --> RDS
    ASG --> VPCE
    VPCE --> S3["Amazon S3 Bucket\n(orgs/{orgId}/docs/*, SSE-AES256)"]
    ASG --> SM["AWS Secrets Manager\n(DB Credentials)"]
    ASG --> ECR["Amazon ECR\n(backend & frontend images)"]
    ASG --> CW["Amazon CloudWatch\n(Logs, EMF Tenant Metrics, Dashboard, Alarms)"]
    RDS --> CW
    ALB --> CW
    NAT --> Internet["Internet (OS Updates / External)"]
```

## VPC CIDR Allocation & Subnet Segmentation

| Subnet | CIDR | Availability Zone | Route Table Target | Purpose |
|---|---|---|---|---|
| VPC | `10.0.0.0/16` | Multi-AZ | Local | 65,536 total IPs |
| `public-a` | `10.0.1.0/24` | AZ-a | Internet Gateway (`igw`) | ALB node A + NAT Gateway |
| `public-b` | `10.0.2.0/24` | AZ-b | Internet Gateway (`igw`) | ALB node B |
| `private-app-a` | `10.0.11.0/24` | AZ-a | NAT Gateway + S3 VPCE | EC2 ASG Docker nodes |
| `private-app-b` | `10.0.12.0/24` | AZ-b | NAT Gateway + S3 VPCE | EC2 ASG Docker nodes |
| `private-db-a` | `10.0.21.0/24` | AZ-a | Local VPC only | Amazon RDS MySQL |
| `private-db-b` | `10.0.22.0/24` | AZ-b | Local VPC only | Amazon RDS subnet group / Multi-AZ standby |

## Security Group Chaining & IAM Policies

| Security Group | Inbound Allowed | Notes |
|---|---|---|
| `cloudspace-alb-sg` | `TCP 80, 443` from `0.0.0.0/0` | Public entry point |
| `cloudspace-ec2-sg` | `TCP 80` from `cloudspace-alb-sg` only | No SSH port 22 exposed; uses AWS SSM Session Manager |
| `cloudspace-rds-sg` | `TCP 3306` from `cloudspace-ec2-sg` only | Zero internet or public access |

The EC2 instance role (`cloudspace-prod-ec2-role`) follows least privilege:
- Pulls container images from ECR
- Reads/writes S3 objects strictly under `orgs/*`
- Reads only `cloudspace/prod/app*` from AWS Secrets Manager
- Writes logs/metrics to `/cloudspace/*` CloudWatch Log Groups
- Uses `AmazonSSMManagedInstanceCore` for keyless administration

## Multi-Tenant Data Isolation Strategy
1. **Application Layer**: Every tenant-scoped route verifies the hashed bearer session token in MySQL `sessions`, checks active organization status (`active`/`suspended`), verifies active `membership`, and enforces RBAC (`admin`, `manager`, `member`).
2. **Database Layer (MySQL InnoDB / RDS MySQL)**: Composite unique keys `(organization_id, id)` and composite foreign keys ensure a project, workspace, task, or document in Org A can never reference a parent record belonging to Org B. (An equivalent PostgreSQL Row-Level Security schema is also provided at `backend/src/db/migrations/postgres/`.)
3. **Object Storage Layer (Amazon S3)**: All keys are server-generated under `orgs/{organizationId}/docs/{docId}/{sanitizedFileName}`, encrypted with SSE-AES256, public access blocked, and served via short-lived presigned URLs.

## CloudWatch Observability (All 5 Pillars)
- **Tenant activity**: CloudWatch EMF custom metric `TenantMutationCount` (dimensioned by `OrganizationId`), plus admin-only `/api/v1/organizations/:orgId/metrics` and `audit_logs`.
- **Application performance**: EMF `RequestLatencyMs` (Average, p95) and ALB `TargetResponseTime`.
- **Request distribution**: ALB `RequestCount`, `HTTPCode_Target_2XX/4XX/5XX`, plus `instanceId` & `availabilityZone` in `/api/v1/health` and `/api/v1/metrics`.
- **Resource utilization**: EC2 `CPUUtilization`, CloudWatch Agent `mem_used_percent` & `disk.used_percent`, RDS `CPUUtilization`, `FreeStorageSpace`, and `DatabaseConnections`.
- **Scaling behavior**: ASG `GroupDesiredCapacity`, `GroupInServiceInstances`, `GroupPendingInstances`, and `GroupTerminatingInstances` (driven by CPU 60% & ALB 500 req/target target-tracking policies).
