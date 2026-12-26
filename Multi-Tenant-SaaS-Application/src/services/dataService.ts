import type { CloudSpaceDataset } from '@/data/mockData';
import type { Membership, Organization, Project, Role, Task, TaskStatus, User, Workspace } from '@/types';

const STORAGE_KEYS = {
  SESSION: 'cloudspace_v1_session',
  TOKEN: 'cloudspace_v1_auth_token',
  THEME: 'cloudspace_v1_theme',
  VIEW_CACHE: 'cloudspace_v1_view_cache',
} as const;

const API_BASE = '/api/v1';

export interface PersistedSession {
  isAuthenticated: boolean;
  currentUserId: string | null;
  activeOrganizationId: string | null;
}

export interface BootstrapResponse {
  session: PersistedSession;
  dataset: CloudSpaceDataset;
}

export interface AuthResponse extends BootstrapResponse {
  token: string;
}

export const signedOut: PersistedSession = {
  isAuthenticated: false,
  currentUserId: null,
  activeOrganizationId: null,
};

export function createEmptyDataset(): CloudSpaceDataset {
  return {
    organizations: [],
    users: [],
    memberships: [],
    workspaces: [],
    projects: [],
    tasks: [],
    auditLogs: [],
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function readJson<T>(storage: Storage, key: string): T | null {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function getToken(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.TOKEN);
  } catch {
    return null;
  }
}

function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(STORAGE_KEYS.TOKEN, token);
    else localStorage.removeItem(STORAGE_KEYS.TOKEN);
  } catch {
    // Token remains in memory for the current tab.
  }
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Unable to reach the backend server. Ensure the API and MySQL are running.');
  }

  const contentType = response.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const err = body?.error;
    throw new ApiError(
      response.status,
      typeof err?.code === 'string' ? err.code : 'REQUEST_FAILED',
      typeof err?.message === 'string' ? err.message : `Request failed (${response.status}).`,
    );
  }

  return body as T;
}

export const dataService = {
  loadDataset(): CloudSpaceDataset {
    if (!getToken()) return createEmptyDataset();
    const cached = readJson<CloudSpaceDataset>(sessionStorage, STORAGE_KEYS.VIEW_CACHE);
    if (
      cached &&
      Array.isArray(cached.organizations) &&
      Array.isArray(cached.memberships) &&
      Array.isArray(cached.users) &&
      Array.isArray(cached.workspaces) &&
      Array.isArray(cached.projects) &&
      Array.isArray(cached.tasks) &&
      Array.isArray(cached.auditLogs)
    ) {
      return cached;
    }
    return createEmptyDataset();
  },

  saveDataset(dataset: CloudSpaceDataset): boolean {
    try {
      sessionStorage.setItem(STORAGE_KEYS.VIEW_CACHE, JSON.stringify(dataset));
      return true;
    } catch {
      return false;
    }
  },

  clearCache(): void {
    try {
      sessionStorage.removeItem(STORAGE_KEYS.VIEW_CACHE);
    } catch {
      // Ignore storage errors.
    }
  },

  loadToken(): string | null {
    return getToken();
  },

  saveToken(token: string | null): void {
    setToken(token);
  },

  loadSession(): PersistedSession {
    if (!getToken()) return signedOut;
    return readJson<PersistedSession>(localStorage, STORAGE_KEYS.SESSION) ?? signedOut;
  },

  saveSession(session: PersistedSession): void {
    try {
      if (session.isAuthenticated) {
        localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
      } else {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
      }
    } catch {
      // Session remains in memory.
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

  api: {
    bootstrap(): Promise<BootstrapResponse> {
      return apiRequest<BootstrapResponse>('/bootstrap');
    },
    demoLogin(email: string): Promise<AuthResponse> {
      return apiRequest<AuthResponse>('/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
    },
    tryDemo(): Promise<AuthResponse> {
      return apiRequest<AuthResponse>('/auth/demo', { method: 'POST' });
    },
    demoSignup(input: {
      name: string;
      email: string;
      organizationName: string;
      userId?: string;
      organizationId?: string;
      workspaceId?: string;
      membershipId?: string;
    }): Promise<AuthResponse> {
      return apiRequest<AuthResponse>('/auth/demo-signup', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },
    loginWithPassword(email: string, password: string): Promise<AuthResponse> {
      return apiRequest<AuthResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
    },
    logout(): Promise<{ ok: boolean }> {
      return apiRequest<{ ok: boolean }>('/auth/logout', { method: 'POST' });
    },
    switchOrganization(organizationId: string): Promise<BootstrapResponse> {
      return apiRequest<BootstrapResponse>('/auth/switch-organization', {
        method: 'POST',
        body: JSON.stringify({ organizationId }),
      });
    },
    updateCurrentUser(details: Pick<User, 'name' | 'email'>): Promise<{ user: User }> {
      return apiRequest<{ user: User }>('/me', {
        method: 'PATCH',
        body: JSON.stringify(details),
      });
    },
    createOrganization(input: {
      id: string;
      workspaceId: string;
      membershipId: string;
      name: string;
      description: string;
    }): Promise<BootstrapResponse> {
      return apiRequest<BootstrapResponse>('/organizations', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },
    joinOrganization(organizationId: string): Promise<BootstrapResponse> {
      return apiRequest<BootstrapResponse>(`/organizations/${encodeURIComponent(organizationId)}/join`, {
        method: 'POST',
      });
    },
    updateOrganization(
      organizationId: string,
      details: Pick<Organization, 'name' | 'description'>,
      settings: Organization['settings'],
    ): Promise<{ organization: Organization }> {
      return apiRequest<{ organization: Organization }>(
        `/organizations/${encodeURIComponent(organizationId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ ...details, settings }),
        },
      );
    },
    createWorkspace(
      organizationId: string,
      input: Pick<Workspace, 'id' | 'name' | 'description' | 'isPrivate'>,
    ): Promise<{ workspace: Workspace }> {
      return apiRequest<{ workspace: Workspace }>(
        `/organizations/${encodeURIComponent(organizationId)}/workspaces`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      );
    },
    updateWorkspace(
      organizationId: string,
      workspaceId: string,
      details: Pick<Workspace, 'name' | 'description' | 'isPrivate'>,
    ): Promise<{ workspace: Workspace }> {
      return apiRequest<{ workspace: Workspace }>(
        `/organizations/${encodeURIComponent(organizationId)}/workspaces/${encodeURIComponent(workspaceId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(details),
        },
      );
    },
    deleteWorkspace(organizationId: string, workspaceId: string): Promise<{ ok: boolean }> {
      return apiRequest<{ ok: boolean }>(
        `/organizations/${encodeURIComponent(organizationId)}/workspaces/${encodeURIComponent(workspaceId)}`,
        { method: 'DELETE' },
      );
    },
    createProject(
      organizationId: string,
      input: Pick<Project, 'id' | 'workspaceId' | 'name' | 'description'>,
    ): Promise<{ project: Project }> {
      return apiRequest<{ project: Project }>(
        `/organizations/${encodeURIComponent(organizationId)}/projects`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      );
    },
    createTask(
      organizationId: string,
      projectId: string,
      input: Pick<Task, 'id' | 'title' | 'description' | 'assigneeId' | 'dueDate'>,
    ): Promise<{ task: Task }> {
      return apiRequest<{ task: Task }>(
        `/organizations/${encodeURIComponent(organizationId)}/tasks`,
        {
          method: 'POST',
          body: JSON.stringify({ ...input, projectId }),
        },
      );
    },
    updateTask(
      organizationId: string,
      taskId: string,
      details: Pick<Task, 'title' | 'description' | 'assigneeId' | 'dueDate'>,
    ): Promise<{ task: Task }> {
      return apiRequest<{ task: Task }>(
        `/organizations/${encodeURIComponent(organizationId)}/tasks/${encodeURIComponent(taskId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(details),
        },
      );
    },
    moveTask(organizationId: string, taskId: string, status: TaskStatus): Promise<{ task: Task }> {
      return apiRequest<{ task: Task }>(
        `/organizations/${encodeURIComponent(organizationId)}/tasks/${encodeURIComponent(taskId)}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        },
      );
    },
    inviteMember(
      organizationId: string,
      input: { id: string; userId: string; name: string; email: string; role: Role },
    ): Promise<{ membership: Membership; user: User }> {
      return apiRequest<{ membership: Membership; user: User }>(
        `/organizations/${encodeURIComponent(organizationId)}/members/invite`,
        {
          method: 'POST',
          body: JSON.stringify(input),
        },
      );
    },
    updateMembership(
      organizationId: string,
      membershipId: string,
      role: Role,
    ): Promise<{ membership: Membership }> {
      return apiRequest<{ membership: Membership }>(
        `/organizations/${encodeURIComponent(organizationId)}/members/${encodeURIComponent(membershipId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ role }),
        },
      );
    },
    removeMember(
      organizationId: string,
      membershipId: string,
    ): Promise<{ ok: boolean; canceledInvitation: boolean }> {
      return apiRequest<{ ok: boolean; canceledInvitation: boolean }>(
        `/organizations/${encodeURIComponent(organizationId)}/members/${encodeURIComponent(membershipId)}`,
        { method: 'DELETE' },
      );
    },
  },
};
