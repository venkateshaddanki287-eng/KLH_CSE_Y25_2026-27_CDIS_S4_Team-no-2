import fs from 'node:fs';
import path from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config.js';
import { AppError, badRequest } from '../lib/errors.js';

function sanitizeFileName(raw: string): string {
  const base = path.basename(raw).replace(/[^a-zA-Z0-9._-]/g, '_');
  const trimmed = base.replace(/^\.+/, '').slice(0, 140);
  if (!trimmed) throw badRequest('Provide a valid file name.');
  return trimmed;
}

let s3Client: S3Client | null = null;
function getS3Client(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({ region: config.storage.awsRegion });
  }
  return s3Client;
}

function assertTenantObjectKey(orgId: string, objectKey: string): void {
  const requiredPrefix = `orgs/${orgId}/`;
  if (!objectKey.startsWith(requiredPrefix) || objectKey.includes('..')) {
    throw new AppError(403, 'INVALID_OBJECT_KEY', 'Object key violates tenant isolation boundary.');
  }
}

export const storageService = {
  buildTenantKey(orgId: string, docId: string, fileName: string): { sanitizedName: string; objectKey: string } {
    const sanitizedName = sanitizeFileName(fileName);
    return {
      sanitizedName,
      objectKey: `orgs/${orgId}/docs/${docId}/${sanitizedName}`,
    };
  },

  getActiveBackend(): { backend: 's3' | 'local'; bucketName: string } {
    if (config.storage.driver === 'disabled') {
      throw new AppError(503, 'STORAGE_DISABLED', 'Document storage is disabled on this server.');
    }
    if (config.storage.driver === 's3') {
      if (!config.storage.s3Bucket) {
        throw new AppError(503, 'S3_NOT_CONFIGURED', 'S3_BUCKET is not configured on this server.');
      }
      return { backend: 's3', bucketName: config.storage.s3Bucket };
    }
    return { backend: 'local', bucketName: 'local-dev' };
  },

  async createUploadUrl(input: {
    orgId: string;
    objectKey: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<string | null> {
    assertTenantObjectKey(input.orgId, input.objectKey);
    if (config.storage.driver !== 's3' || !config.storage.s3Bucket) {
      return null;
    }
    const command = new PutObjectCommand({
      Bucket: config.storage.s3Bucket,
      Key: input.objectKey,
      ContentType: input.mimeType,
      ContentLength: input.sizeBytes,
      ServerSideEncryption: 'AES256',
      Metadata: { organizationId: input.orgId },
    });
    return getSignedUrl(getS3Client(), command, { expiresIn: config.storage.presignTtlSeconds });
  },

  async createDownloadUrl(input: {
    orgId: string;
    objectKey: string;
    storageBackend: 's3' | 'local';
    bucketName: string;
    fileName: string;
  }): Promise<string | null> {
    assertTenantObjectKey(input.orgId, input.objectKey);
    if (input.storageBackend !== 's3') return null;
    const bucket = input.bucketName || config.storage.s3Bucket;
    if (!bucket) return null;

    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: input.objectKey,
      ResponseContentDisposition: `attachment; filename="${sanitizeFileName(input.fileName)}"`,
    });
    return getSignedUrl(getS3Client(), command, { expiresIn: config.storage.presignTtlSeconds });
  },

  async deleteObject(input: {
    orgId: string;
    objectKey: string;
    storageBackend: 's3' | 'local';
    bucketName: string;
  }): Promise<void> {
    assertTenantObjectKey(input.orgId, input.objectKey);
    if (input.storageBackend === 's3') {
      const bucket = input.bucketName || config.storage.s3Bucket;
      if (!bucket) return;
      await getS3Client().send(new DeleteObjectCommand({ Bucket: bucket, Key: input.objectKey }));
      return;
    }
    const root = path.resolve(process.cwd(), config.storage.localDir);
    const fullPath = path.resolve(root, input.objectKey);
    if (fullPath.startsWith(root + path.sep) && fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  },
};
