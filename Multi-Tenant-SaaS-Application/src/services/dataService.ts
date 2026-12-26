import { createInitialDataset, type CloudSpaceDataset } from '@/data/mockData';
import { normalizeRole } from '@/lib/permissions';
import type { TaskStatus } from '@/types';

const STORAGE_KEYS = {
  DATASET: 'cloudspace_v1_dataset',
  SESSION: 'cloudspace_v1_session',
  THEME: 'cloudspace_v1_theme',
} as const;

export interface PersistedSession {
  isAuthenticated: boolean;
  currentUserId: string | null;
  activeOrganizationId: string | null;
}

export const signedOut: PersistedSession = {
  isAuthenticated: false, currentUserId: null, activeOrganizationId: null,
};

function read<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function migrateDataset(dataset: CloudSpaceDataset): CloudSpaceDataset {
  const titles = {
    org_nexus: ['Nexus Technologies', 'Tech Solutions'],
    org_horizon: ['Horizon Enterprises', 'Creative Studio'],
  };
  return {
    ...dataset,
    organizations: dataset.organizations.map((org) => {
      const renamed = titles[org.id as keyof typeof titles];
      return renamed?.[0] === org.name ? { ...org, name: renamed[1] } : org;
    }),
    memberships: dataset.memberships.map((membership) => ({ ...membership, role: normalizeRole(membership.role) })),
    tasks: dataset.tasks.map((task) => {
      const status: TaskStatus = task.status === 'completed' || task.status === 'in_progress' || String(task.status) === 'in_review'
        ? (task.status === 'completed' ? 'completed' : 'in_progress')
        : 'todo';
      return status === task.status ? task : { ...task, status };
    }),
  };
}

export const dataService = {
  loadDataset(): CloudSpaceDataset {
    const saved = read<CloudSpaceDataset>(STORAGE_KEYS.DATASET);
    if (saved && Array.isArray(saved.organizations) && Array.isArray(saved.memberships) &&
        Array.isArray(saved.users) && Array.isArray(saved.workspaces) && Array.isArray(saved.projects) &&
        Array.isArray(saved.tasks) && Array.isArray(saved.auditLogs)) {
      return migrateDataset(saved);
    }
    return createInitialDataset();
  },

  saveDataset(dataset: CloudSpaceDataset): boolean {
    try {
      localStorage.setItem(STORAGE_KEYS.DATASET, JSON.stringify(dataset));
      return true;
    } catch {
      return false;
    }
  },

  loadSession(): PersistedSession {
    return read<PersistedSession>(STORAGE_KEYS.SESSION) ?? signedOut;
  },

  saveSession(session: PersistedSession): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
    } catch {
      // The session remains available until the page is closed.
    }
  },

  loadTheme(): 'light' | 'dark' {
    try {
      return localStorage.getItem(STORAGE_KEYS.THEME) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  },

  saveTheme(theme: 'light' | 'dark'): void {
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, theme);
    } catch {
      // The theme still applies to the current page.
    }
  },
};
