import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(4000),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  DB_CLIENT: z.enum(['mysql', 'postgres']).default('mysql'),

  // MySQL (default — managed via MySQL Workbench locally or Amazon RDS MySQL)
  MYSQL_HOST: z.string().default('127.0.0.1'),
  MYSQL_PORT: z.coerce.number().int().positive().max(65535).default(3306),
  MYSQL_USER: z.string().default('cloudspace_app'),
  MYSQL_PASSWORD: z.string().default('CloudSpaceDb!2026'),
  MYSQL_DATABASE: z.string().default('cloudspace'),
  MYSQL_SSL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  MYSQL_SSL_CA: z.string().optional(),
  MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  // PostgreSQL / Amazon RDS (optional when DB_CLIENT=postgres)
  DATABASE_URL: z.string().optional(),
  DATABASE_SSL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  // Security / Sessions
  SESSION_TTL_HOURS: z.coerce.number().int().positive().max(24 * 365).default(168),
  DEMO_USER_PASSWORD: z.string().min(8).default('CloudSpaceDemo!2026'),
  ENABLE_DEMO_AUTH: z.enum(['true', 'false']).optional(),
  AUTO_SEED: z.enum(['true', 'false']).optional(),

  // Amazon S3 File Storage (set STORAGE_DRIVER=s3 and S3_BUCKET on AWS EC2)
  STORAGE_DRIVER: z.enum(['s3', 'local', 'disabled']).default('local'),
  LOCAL_STORAGE_DIR: z.string().default('./data/uploads'),
  AWS_REGION: z.string().default('ap-south-1'),
  S3_BUCKET: z.string().optional(),
  S3_PRESIGN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().max(100 * 1024 * 1024).default(25 * 1024 * 1024),

  // Amazon CloudWatch Embedded Metric Format (EMF)
  CLOUDWATCH_EMF_ENABLED: z.enum(['true', 'false']).optional(),
  CLOUDWATCH_NAMESPACE: z.string().default('CloudSpace/SaaS'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid backend environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;

if (raw.DB_CLIENT === 'postgres' && !raw.DATABASE_URL) {
  console.error('DATABASE_URL is required when DB_CLIENT=postgres');
  process.exit(1);
}

export const config = {
  nodeEnv: raw.NODE_ENV,
  isProduction: raw.NODE_ENV === 'production',
  port: raw.PORT,
  corsOrigins: raw.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean),
  dbClient: raw.DB_CLIENT,
  mysql: {
    host: raw.MYSQL_HOST,
    port: raw.MYSQL_PORT,
    user: raw.MYSQL_USER,
    password: raw.MYSQL_PASSWORD,
    database: raw.MYSQL_DATABASE,
    ssl: raw.MYSQL_SSL,
    sslCaPath: raw.MYSQL_SSL_CA,
    allowPublicKeyRetrieval: raw.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL,
  },
  databaseUrl: raw.DATABASE_URL,
  databaseSsl: raw.DATABASE_SSL,
  sessionTtlMs: raw.SESSION_TTL_HOURS * 60 * 60 * 1000,
  demoUserPassword: raw.DEMO_USER_PASSWORD,
  // Demo passwordless endpoints are enabled in dev/test only unless explicitly enabled.
  enableDemoAuth:
    raw.ENABLE_DEMO_AUTH !== undefined
      ? raw.ENABLE_DEMO_AUTH === 'true'
      : raw.NODE_ENV !== 'production',
  autoSeed:
    raw.AUTO_SEED !== undefined
      ? raw.AUTO_SEED === 'true'
      : raw.NODE_ENV !== 'production',
  storage: {
    driver: raw.STORAGE_DRIVER,
    localDir: raw.LOCAL_STORAGE_DIR,
    awsRegion: raw.AWS_REGION,
    s3Bucket: raw.S3_BUCKET,
    presignTtlSeconds: raw.S3_PRESIGN_TTL_SECONDS,
    maxUploadBytes: raw.MAX_UPLOAD_BYTES,
  },
  cloudWatch: {
    emfEnabled:
      raw.CLOUDWATCH_EMF_ENABLED !== undefined
        ? raw.CLOUDWATCH_EMF_ENABLED === 'true'
        : raw.NODE_ENV === 'production',
    namespace: raw.CLOUDWATCH_NAMESPACE,
  },
} as const;
