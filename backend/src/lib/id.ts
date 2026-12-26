import crypto from 'node:crypto';

const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,80}$/;

export function generateId(prefix: string): string {
  const time = Date.now().toString(36).slice(-4);
  const random = crypto.randomBytes(5).toString('hex');
  return `${prefix}_${time}${random}`;
}

export function isValidId(id: string): boolean {
  return SAFE_ID_PATTERN.test(id);
}

export function resolveId(prefix: string, candidate?: string): string {
  if (candidate && isValidId(candidate)) {
    return candidate;
  }
  return generateId(prefix);
}
