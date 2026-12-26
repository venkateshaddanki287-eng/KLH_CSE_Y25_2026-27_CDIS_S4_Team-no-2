import type { Role, TaskStatus } from '../types/domain.js';

export const ROLES: readonly Role[] = ['admin', 'manager', 'member'] as const;
export const TASK_STATUSES: readonly TaskStatus[] = ['todo', 'in_progress', 'completed'] as const;

export function normalizeRole(role: string): Role {
  switch (role) {
    case 'platform_super_admin':
    case 'org_owner':
    case 'org_admin':
    case 'admin':
      return 'admin';
    case 'workspace_manager':
    case 'manager':
      return 'manager';
    default:
      return 'member';
  }
}

export function isValidRole(role: string): role is Role {
  return role === 'admin' || role === 'manager' || role === 'member';
}

export function normalizeTaskStatus(status: string): TaskStatus {
  if (status === 'completed') return 'completed';
  if (status === 'in_progress' || status === 'in_review') return 'in_progress';
  return 'todo';
}

export function isValidTaskStatus(status: string): status is TaskStatus {
  return status === 'todo' || status === 'in_progress' || status === 'completed';
}

export function canManageWork(role: Role | undefined): boolean {
  return role === 'admin' || role === 'manager';
}

export function isAdminRole(role: Role | undefined): boolean {
  return role === 'admin';
}
