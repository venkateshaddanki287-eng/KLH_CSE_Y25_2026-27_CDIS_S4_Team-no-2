-- CloudSpace Multi-Tenant SaaS Schema (MySQL 8.x / InnoDB / utf8mb4)
-- Visible and manageable directly inside MySQL Workbench under schema `cloudspace`.

CREATE TABLE IF NOT EXISTS organizations (
  id VARCHAR(85) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  allow_member_invites TINYINT(1) NOT NULL DEFAULT 1,
  default_workspace_visibility VARCHAR(20) NOT NULL DEFAULT 'public',
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL,
  CONSTRAINT chk_organizations_status CHECK (status IN ('active', 'suspended')),
  CONSTRAINT chk_organizations_visibility CHECK (default_workspace_visibility IN ('public', 'private'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(85) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  avatar_color VARCHAR(20) NOT NULL DEFAULT '#315dc4',
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL,
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id VARCHAR(85) NOT NULL PRIMARY KEY,
  token_hash CHAR(64) NOT NULL,
  user_id VARCHAR(85) NOT NULL,
  active_organization_id VARCHAR(85) NULL,
  expires_at VARCHAR(40) NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  last_seen_at VARCHAR(40) NOT NULL,
  UNIQUE KEY uq_sessions_token_hash (token_hash),
  KEY idx_sessions_user_id (user_id),
  KEY idx_sessions_expires_at (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_sessions_active_org FOREIGN KEY (active_organization_id) REFERENCES organizations(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id VARCHAR(85) NOT NULL PRIMARY KEY,
  token_hash CHAR(64) NOT NULL,
  user_id VARCHAR(85) NOT NULL,
  expires_at VARCHAR(40) NOT NULL,
  used_at VARCHAR(40) NULL,
  created_at VARCHAR(40) NOT NULL,
  UNIQUE KEY uq_password_reset_token_hash (token_hash),
  KEY idx_password_reset_user_id (user_id),
  CONSTRAINT fk_password_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS memberships (
  id VARCHAR(180) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(85) NOT NULL,
  user_id VARCHAR(85) NOT NULL,
  role VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL,
  joined_at VARCHAR(40) NOT NULL,
  UNIQUE KEY uq_memberships_org_user (organization_id, user_id),
  KEY idx_memberships_org_status (organization_id, status),
  KEY idx_memberships_user_status (user_id, status),
  CONSTRAINT chk_memberships_role CHECK (role IN ('admin', 'manager', 'member')),
  CONSTRAINT chk_memberships_status CHECK (status IN ('active', 'invited', 'inactive')),
  CONSTRAINT fk_memberships_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_memberships_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workspaces (
  id VARCHAR(85) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(85) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  admin_user_id VARCHAR(85) NULL,
  is_private TINYINT(1) NOT NULL DEFAULT 0,
  created_at VARCHAR(40) NOT NULL,
  UNIQUE KEY uq_workspaces_org_id (organization_id, id),
  KEY idx_workspaces_org (organization_id),
  CONSTRAINT fk_workspaces_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_workspaces_admin_user FOREIGN KEY (admin_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workspace_members (
  organization_id VARCHAR(85) NOT NULL,
  workspace_id VARCHAR(85) NOT NULL,
  user_id VARCHAR(85) NOT NULL,
  PRIMARY KEY (workspace_id, user_id),
  KEY idx_workspace_members_org_user (organization_id, user_id),
  CONSTRAINT fk_wm_workspace_org FOREIGN KEY (organization_id, workspace_id)
    REFERENCES workspaces(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_wm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS projects (
  id VARCHAR(85) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(85) NOT NULL,
  workspace_id VARCHAR(85) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  created_at VARCHAR(40) NOT NULL,
  UNIQUE KEY uq_projects_org_id (organization_id, id),
  KEY idx_projects_org_workspace (organization_id, workspace_id),
  CONSTRAINT fk_projects_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_projects_workspace_org FOREIGN KEY (organization_id, workspace_id)
    REFERENCES workspaces(organization_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tasks (
  id VARCHAR(85) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(85) NOT NULL,
  workspace_id VARCHAR(85) NOT NULL,
  project_id VARCHAR(85) NOT NULL,
  title VARCHAR(150) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  assignee_id VARCHAR(85) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'todo',
  due_date VARCHAR(40) NOT NULL DEFAULT '',
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL,
  KEY idx_tasks_org_project (organization_id, project_id),
  KEY idx_tasks_org_assignee (organization_id, assignee_id),
  KEY idx_tasks_org_status (organization_id, status),
  CONSTRAINT chk_tasks_status CHECK (status IN ('todo', 'in_progress', 'completed')),
  CONSTRAINT fk_tasks_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_tasks_workspace_org FOREIGN KEY (organization_id, workspace_id)
    REFERENCES workspaces(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_tasks_project_org FOREIGN KEY (organization_id, project_id)
    REFERENCES projects(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_tasks_assignee FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(85) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(85) NOT NULL,
  actor_id VARCHAR(85) NULL,
  actor_name VARCHAR(100) NOT NULL,
  action_type VARCHAR(80) NOT NULL,
  resource_type VARCHAR(60) NOT NULL,
  resource_id VARCHAR(180) NOT NULL,
  resource_name VARCHAR(150) NOT NULL,
  details VARCHAR(500) NOT NULL,
  `timestamp` VARCHAR(40) NOT NULL,
  KEY idx_audit_logs_org_timestamp (organization_id, `timestamp`),
  CONSTRAINT fk_audit_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
