# ☁️ Cloud-Based Multi-Tenant SaaS Application

**Course:** Cloud Infrastructure and Services (25CS2206E)  
**Academic Year:** 2026–2027  
**Project:** 61 — Cloud-Based Multi-Tenant SaaS Application  
**Team:** 2 | **Section:** 4  
**Institution:** KL University

### 👨‍💻 Team Members

| Name | Roll Number |
|---|---|
| G. Jithin | 2520030508 |
| A. Venkatesh | 2520030404 |
| S. Rahul Reddy | 2520030305 |

**Project Guide:** Dr. V. Sireesha

## 📌 Project Overview

A cloud-based **Multi-Tenant SaaS Application (CloudSpace)** that enables multiple organizations to register, manage users, teams, workspaces, projects, tasks, and documents independently on shared cloud infrastructure with strict tenant-level logical data isolation.

## Repository Structure

```text
Multi-Tenant-SaaS-Application/   # React 19 + TypeScript + Vite + Zustand frontend (UI preserved)
backend/                         # Node.js + Express + TypeScript API (MySQL 8.x, S3, CloudWatch EMF)
docker/                          # Production multi-stage Dockerfiles & Nginx reverse proxy
docker-compose.yml               # Local containerized full stack (MySQL + Backend + Frontend/Nginx)
infra/aws-cli/                   # Complete AWS CLI provisioning & teardown scripts (VPC → CloudWatch)
docs/                            # Architecture diagram, CIDR table & AWS CLI deployment runbook
```

## ✨ Key Features

- Multi-tenant organization management, registration, invitations & organization switching
- Verified authentication (`scrypt` password hashing, hashed opaque sessions in MySQL, password reset tokens) + RBAC (`admin`, `manager`, `member`)
- Database-enforced tenant isolation via composite foreign keys `(organization_id, id)` in **MySQL 8.4 / Amazon RDS** (plus optional PostgreSQL Row-Level Security schema)
- Tenant-isolated file storage API backed by **Amazon S3** (`orgs/{orgId}/docs/*`, SSE-AES256, presigned URLs)
- Immutable per-organization `audit_logs`
- **CloudWatch** monitoring: structured JSON logs, Embedded Metric Format (EMF) tenant activity & latency metrics, dashboard, and alarms
- Containerized deployment via **Docker** + **Amazon ECR** on **EC2 Auto Scaling** behind an **Application Load Balancer**

## 🛠️ Technologies & AWS Services

| Service | Purpose |
|---|---|
| Docker | Multi-stage containerization (`docker/backend.Dockerfile`, `docker/frontend.Dockerfile`) |
| Amazon EC2 | Application hosting (Amazon Linux 2023 inside private app subnets) |
| Amazon RDS | Managed MySQL 8.4 relational database with tenant-level isolation |
| Amazon S3 | Private tenant-prefixed file storage with versioning & SSE-AES256 |
| AWS VPC & IAM | `10.0.0.0/16` CIDR, 6 subnets across 2 AZs, NAT GW, S3 VPCE, SG chaining & least-privilege IAM |
| Application Load Balancer | Multi-AZ HTTP/HTTPS traffic distribution & `/api/v1/health` checks |
| EC2 Auto Scaling | CPU (60%) & ALB RequestCountPerTarget (500) target-tracking policies (2–4 nodes) |
| Amazon CloudWatch | Tenant activity, performance, request distribution, resource utilization & scaling behavior |
| Amazon ECR | Private container image registry with scan-on-push & lifecycle cleanup |

## 🚀 Quick Start (Local Development with MySQL + Workbench)

1. Start MySQL 8.4 (`backend/scripts/start-mysql.ps1`) and manage visually with **MySQL Workbench** using [backend/db/workbench_setup.sql](backend/db/workbench_setup.sql).
2. Start backend API:
   ```sh
   cd backend
   npm install
   npm run build
   npm start
   ```
3. Start frontend:
   ```sh
   cd Multi-Tenant-SaaS-Application
   npm install
   npm run dev
   ```
4. Open `http://127.0.0.1:5173/` and choose **Try the demo**.

## Containerized Stack (Docker Compose)

```sh
docker compose up --build
```

## AWS Deployment via AWS CLI

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/AWS_CLI_DEPLOYMENT.md](docs/AWS_CLI_DEPLOYMENT.md). Run a zero-cost preview anytime:

```powershell
.\infra\aws-cli\deploy-all.ps1 -DryRun
```

---

**Academic Project | Cloud Infrastructure and Services | KL University**
