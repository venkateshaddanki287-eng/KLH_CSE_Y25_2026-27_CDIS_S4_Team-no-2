import type { Role, TaskStatus } from '@/types';

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  manager: 'Manager',
  member: 'Member',
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: 'Manages organization settings, members, workspaces, projects and tasks.',
  manager: 'Manages workspaces, projects and tasks.',
  member: 'Views and updates tasks assigned to them.',
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  completed: 'Done',
};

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

export function canManageWork(role: Role | undefined) {
  return role === 'admin' || role === 'manager';
}
