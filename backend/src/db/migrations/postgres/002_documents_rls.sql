-- PostgreSQL / Amazon RDS tenant-isolated documents table with Row-Level Security (RLS).

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  workspace_id TEXT,
  project_id TEXT,
  task_id TEXT,
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  storage_backend TEXT NOT NULL DEFAULT 's3' CHECK (storage_backend IN ('s3', 'local')),
  bucket_name TEXT NOT NULL DEFAULT '',
  object_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (organization_id, workspace_id) REFERENCES workspaces(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_documents_org_created ON documents(organization_id, created_at);
CREATE INDEX IF NOT EXISTS idx_documents_org_workspace ON documents(organization_id, workspace_id);

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS documents_tenant_isolation ON documents;
CREATE POLICY documents_tenant_isolation ON documents
  USING (organization_id = NULLIF(current_setting('app.current_org_id', true), ''))
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_org_id', true), ''));
