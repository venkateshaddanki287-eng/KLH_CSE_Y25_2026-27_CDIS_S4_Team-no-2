-- Tenant-isolated document metadata table backed by Amazon S3 (or local dev storage).
-- Object keys follow strict tenant prefix: orgs/{organization_id}/docs/{id}/{filename}

CREATE TABLE IF NOT EXISTS documents (
  id VARCHAR(85) NOT NULL PRIMARY KEY,
  organization_id VARCHAR(85) NOT NULL,
  workspace_id VARCHAR(85) NULL,
  project_id VARCHAR(85) NULL,
  task_id VARCHAR(85) NULL,
  uploaded_by VARCHAR(85) NULL,
  file_name VARCHAR(200) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT NOT NULL,
  storage_backend VARCHAR(20) NOT NULL DEFAULT 's3',
  bucket_name VARCHAR(120) NOT NULL DEFAULT '',
  object_key VARCHAR(500) NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  KEY idx_documents_org_created (organization_id, created_at),
  KEY idx_documents_org_workspace (organization_id, workspace_id),
  CONSTRAINT chk_documents_size CHECK (size_bytes >= 0),
  CONSTRAINT chk_documents_backend CHECK (storage_backend IN ('s3', 'local')),
  CONSTRAINT fk_documents_org FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  CONSTRAINT fk_documents_workspace_org FOREIGN KEY (organization_id, workspace_id)
    REFERENCES workspaces(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_documents_project_org FOREIGN KEY (organization_id, project_id)
    REFERENCES projects(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_documents_uploader FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
