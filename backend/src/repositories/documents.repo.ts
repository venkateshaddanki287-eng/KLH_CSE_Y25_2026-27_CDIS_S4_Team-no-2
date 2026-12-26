import type { SqlExecutor, SqlValue } from '../db/types.js';
import type { DocumentRecord } from '../types/domain.js';

interface DocumentRow extends Record<string, unknown> {
  id: string;
  organization_id: string;
  workspace_id: string | null;
  project_id: string | null;
  task_id: string | null;
  uploaded_by: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number | string;
  storage_backend: 's3' | 'local';
  bucket_name: string;
  object_key: string;
  created_at: string;
}

function toDocument(row: DocumentRow): DocumentRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    taskId: row.task_id,
    uploadedBy: row.uploaded_by ?? '',
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    storageBackend: row.storage_backend,
    bucketName: row.bucket_name,
    objectKey: row.object_key,
    createdAt: row.created_at,
  };
}

export const documentsRepo = {
  async listByOrg(
    tx: SqlExecutor,
    orgId: string,
    filters: { workspaceId?: string; projectId?: string; taskId?: string } = {},
  ): Promise<DocumentRecord[]> {
    const clauses: string[] = ['organization_id = ?'];
    const params: SqlValue[] = [orgId];

    if (filters.workspaceId) {
      clauses.push('workspace_id = ?');
      params.push(filters.workspaceId);
    }
    if (filters.projectId) {
      clauses.push('project_id = ?');
      params.push(filters.projectId);
    }
    if (filters.taskId) {
      clauses.push('task_id = ?');
      params.push(filters.taskId);
    }

    const rows = await tx.query<DocumentRow>(
      `SELECT id, organization_id, workspace_id, project_id, task_id, uploaded_by, file_name,
              mime_type, size_bytes, storage_backend, bucket_name, object_key, created_at
       FROM documents
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at DESC`,
      params,
    );
    return rows.map(toDocument);
  },

  async findByIdInOrg(tx: SqlExecutor, orgId: string, docId: string): Promise<DocumentRecord | null> {
    const row = await tx.queryOne<DocumentRow>(
      `SELECT id, organization_id, workspace_id, project_id, task_id, uploaded_by, file_name,
              mime_type, size_bytes, storage_backend, bucket_name, object_key, created_at
       FROM documents
       WHERE organization_id = ? AND id = ?`,
      [orgId, docId],
    );
    return row ? toDocument(row) : null;
  },

  async create(tx: SqlExecutor, doc: DocumentRecord): Promise<DocumentRecord> {
    await tx.execute(
      `INSERT INTO documents
        (id, organization_id, workspace_id, project_id, task_id, uploaded_by, file_name,
         mime_type, size_bytes, storage_backend, bucket_name, object_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        doc.id,
        doc.organizationId,
        doc.workspaceId,
        doc.projectId,
        doc.taskId,
        doc.uploadedBy || null,
        doc.fileName,
        doc.mimeType,
        doc.sizeBytes,
        doc.storageBackend,
        doc.bucketName,
        doc.objectKey,
        doc.createdAt,
      ],
    );
    return doc;
  },

  async deleteByIdInOrg(tx: SqlExecutor, orgId: string, docId: string): Promise<number> {
    const res = await tx.execute('DELETE FROM documents WHERE organization_id = ? AND id = ?', [orgId, docId]);
    return res.changes;
  },
};
