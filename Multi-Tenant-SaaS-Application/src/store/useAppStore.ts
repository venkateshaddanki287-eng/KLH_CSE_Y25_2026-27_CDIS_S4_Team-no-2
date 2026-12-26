import { create } from 'zustand';
import type { CloudSpaceDataset } from '@/data/mockData';
import { canManageWork, TASK_STATUS_LABELS } from '@/lib/permissions';
import { generateId } from '@/lib/utils';
import {
  ApiError,
  createEmptyDataset,
  dataService,
  signedOut,
  type BootstrapResponse,
  type PersistedSession,
} from '@/services/dataService';
import type { Membership, Organization, Project, Role, Task, TaskStatus, User, Workspace } from '@/types';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'error' | 'warning';
}

type WorkspaceDetails = Pick<Workspace, 'name' | 'description' | 'isPrivate'>;
type ProjectDetails = Pick<Project, 'name' | 'description' | 'workspaceId'>;
type TaskDetails = Pick<Task, 'title' | 'description' | 'assigneeId' | 'dueDate'>;
type OrganizationDetails = Pick<Organization, 'name' | 'description'>;
type AccountDetails = Pick<User, 'name' | 'email'>;

interface AppState extends PersistedSession {
  dataset: CloudSpaceDataset;
  theme: 'light' | 'dark';
  toasts: ToastMessage[];
  setTheme: (theme: 'light' | 'dark') => void;
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  login: (email: string) => boolean;
  tryDemo: () => boolean;
  signup: (details: AccountDetails, organizationName: string) => boolean;
  logout: () => void;
  switchOrganization: (id: string) => boolean;
  createOrganization: (details: OrganizationDetails) => boolean;
  joinOrganization: (id: string) => boolean;
  updateOrganization: (details: OrganizationDetails, settings: Organization['settings']) => boolean;
  updateCurrentUser: (details: AccountDetails) => boolean;
  createWorkspace: (details: WorkspaceDetails) => boolean;
  updateWorkspace: (id: string, details: WorkspaceDetails) => boolean;
  deleteWorkspace: (id: string) => boolean;
  createProject: (details: ProjectDetails) => Project | null;
  createTask: (projectId: string, details: TaskDetails) => boolean;
  updateTask: (id: string, details: TaskDetails) => boolean;
  moveTask: (id: string, status: TaskStatus) => boolean;
  inviteMember: (details: AccountDetails, role: Role) => boolean;
  updateMembership: (id: string, role: Role) => boolean;
  removeMember: (id: string) => boolean;
}

export function getOrganizationMembership(
  dataset: CloudSpaceDataset,
  userId: string | null,
  organizationId: string | null,
) {
  if (!userId || !dataset.organizations.some((org) => org.id === organizationId && org.status === 'active')) {
    return;
  }
  return dataset.memberships.find(
    (member) =>
      member.organizationId === organizationId && member.userId === userId && member.status === 'active',
  );
}

function createMembership(
  organizationId: string,
  userId: string,
  role: Role,
  status: Membership['status'],
): Membership {
  return {
    id: generateId('mem'),
    organizationId,
    userId,
    role,
    status,
    workspaceIds: [],
    joinedAt: new Date().toISOString(),
  };
}

function cleanAccount(details: AccountDetails) {
  return { name: details.name.trim(), email: details.email.trim().toLowerCase() };
}

function createUser(details: AccountDetails): User {
  return { ...details, id: generateId('usr'), avatarColor: '#315dc4' };
}

function addOrganization(dataset: CloudSpaceDataset, userId: string, details: OrganizationDetails) {
  const org: Organization = {
    id: generateId('org'),
    name: details.name.trim(),
    description: details.description.trim(),
    status: 'active',
    settings: { allowMemberInvites: true, defaultWorkspaceVisibility: 'public' },
  };
  const member = createMembership(org.id, userId, 'admin', 'active');
  const workspace: Workspace = {
    id: generateId('ws'),
    organizationId: org.id,
    adminUserId: userId,
    name: 'General',
    description: 'A shared workspace for your team.',
    isPrivate: false,
    memberIds: [userId],
    createdAt: member.joinedAt,
  };
  member.workspaceIds = [workspace.id];
  return {
    org,
    member,
    workspace,
    next: {
      ...dataset,
      organizations: [...dataset.organizations, org],
      memberships: [...dataset.memberships, member],
      workspaces: [...dataset.workspaces, workspace],
    },
  };
}

const initialDataset = dataService.loadDataset();
const storedSession = dataService.loadSession();
const initialSession =
  dataService.loadToken() && storedSession.isAuthenticated && storedSession.currentUserId
    ? storedSession
    : signedOut;
const initialTheme = dataService.loadTheme();

if (typeof document !== 'undefined') {
  document.documentElement.classList.toggle('dark', initialTheme === 'dark');
}

// FIFO queue so chained mutations always reach MySQL in the exact order invoked.
let mutationQueue: Promise<void> = Promise.resolve();
let sessionEpoch = 0;

function enqueueMutation(work: () => Promise<void>): void {
  mutationQueue = mutationQueue.then(work, work);
}

export const useAppStore = create<AppState>((set, get) => {
  function report(title: string) {
    get().addToast({ title, variant: 'error' });
    return false;
  }

  function applyDataset(dataset: CloudSpaceDataset) {
    dataService.saveDataset(dataset);
    set({ dataset });
  }

  function applyBootstrap(payload: BootstrapResponse, clearToasts = false) {
    dataService.saveSession(payload.session);
    dataService.saveDataset(payload.dataset);
    set((state) => ({
      ...payload.session,
      dataset: payload.dataset,
      toasts: clearToasts ? [] : state.toasts,
    }));
  }

  function clearSessionState() {
    sessionEpoch += 1;
    dataService.saveToken(null);
    dataService.saveSession(signedOut);
    dataService.clearCache();
    set({ ...signedOut, dataset: createEmptyDataset(), toasts: [] });
  }

  function changeSessionOptimistic(userId: string | null, organizationId: string | null) {
    const session: PersistedSession = {
      isAuthenticated: Boolean(userId),
      currentUserId: userId,
      activeOrganizationId: organizationId,
    };
    dataService.saveSession(session);
    set({ ...session, toasts: [] });
    return true;
  }

  async function refreshFromServer(expectedEpoch: number): Promise<void> {
    if (!dataService.loadToken() || expectedEpoch !== sessionEpoch) return;
    try {
      const payload = await dataService.api.bootstrap();
      if (expectedEpoch === sessionEpoch) {
        applyBootstrap(payload);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && expectedEpoch === sessionEpoch) {
        clearSessionState();
      }
    }
  }

  function handleMutationError(err: unknown, expectedEpoch: number, fallback: string) {
    if (expectedEpoch !== sessionEpoch) return;
    if (err instanceof ApiError && err.status === 401) {
      clearSessionState();
      get().addToast({ title: err.message || 'Session expired. Please sign in again.', variant: 'error' });
      return;
    }
    const message = err instanceof Error && err.message ? err.message : fallback;
    report(message);
    void refreshFromServer(expectedEpoch);
  }

  function syncWithServer(
    task: () => Promise<void>,
    fallbackError: string,
    successMessage?: string,
  ) {
    const expectedEpoch = sessionEpoch;
    enqueueMutation(async () => {
      if (expectedEpoch !== sessionEpoch) return;
      try {
        await task();
        if (expectedEpoch !== sessionEpoch) return;
        if (successMessage) get().addToast({ title: successMessage, variant: 'success' });
      } catch (err) {
        handleMutationError(err, expectedEpoch, fallbackError);
      }
    });
  }

  function tenant() {
    const { dataset, currentUserId, activeOrganizationId, isAuthenticated } = get();
    if (!isAuthenticated) return;
    const membership = getOrganizationMembership(dataset, currentUserId, activeOrganizationId);
    if (!membership) return;
    const org = dataset.organizations.find(({ id }) => id === membership.organizationId);
    if (org) return { dataset, org, role: membership.role, userId: membership.userId };
  }

  function activeAssignee(dataset: CloudSpaceDataset, orgId: string, userId: string) {
    return !userId || Boolean(getOrganizationMembership(dataset, userId, orgId));
  }

  // Hydrate authoritative state from MySQL immediately when a stored session token exists.
  if (typeof window !== 'undefined' && dataService.loadToken()) {
    const bootEpoch = sessionEpoch;
    queueMicrotask(() => {
      void refreshFromServer(bootEpoch);
    });
  }

  return {
    ...initialSession,
    dataset: initialDataset,
    theme: initialTheme,
    toasts: [],
    setTheme: (theme) => {
      dataService.saveTheme(theme);
      document.documentElement.classList.toggle('dark', theme === 'dark');
      set({ theme });
    },
    addToast: (toast) => {
      const id = generateId('toast');
      set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }));
      setTimeout(() => get().dismissToast(id), 4000);
    },
    dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),

    login: (email) => {
      const normalized = email.trim().toLowerCase();
      if (!normalized) return report('Enter your email address.');
      const nextEpoch = ++sessionEpoch;
      void (async () => {
        try {
          const auth = await dataService.api.demoLogin(normalized);
          if (nextEpoch !== sessionEpoch) return;
          dataService.saveToken(auth.token);
          applyBootstrap(auth, true);
        } catch (err) {
          if (nextEpoch !== sessionEpoch) return;
          report(err instanceof Error ? err.message : 'No account found for that email.');
        }
      })();
      return true;
    },

    tryDemo: () => {
      const nextEpoch = ++sessionEpoch;
      void (async () => {
        try {
          const auth = await dataService.api.tryDemo();
          if (nextEpoch !== sessionEpoch) return;
          dataService.saveToken(auth.token);
          applyBootstrap(auth, true);
        } catch (err) {
          if (nextEpoch !== sessionEpoch) return;
          report(err instanceof Error ? err.message : 'The sample account is unavailable.');
        }
      })();
      return true;
    },

    signup: (details, organizationName) => {
      const { isAuthenticated } = get();
      const account = cleanAccount(details);
      if (isAuthenticated || !account.name || !account.email || !organizationName.trim()) {
        return report('Complete all fields to continue.');
      }
      const nextEpoch = ++sessionEpoch;
      void (async () => {
        try {
          const auth = await dataService.api.demoSignup({
            name: account.name,
            email: account.email,
            organizationName: organizationName.trim(),
          });
          if (nextEpoch !== sessionEpoch) return;
          dataService.saveToken(auth.token);
          applyBootstrap(auth, true);
        } catch (err) {
          if (nextEpoch !== sessionEpoch) return;
          report(err instanceof Error ? err.message : 'Could not create your account.');
        }
      })();
      return true;
    },

    logout: () => {
      const hasToken = Boolean(dataService.loadToken());
      if (hasToken) {
        void dataService.api.logout().catch(() => undefined);
      }
      clearSessionState();
    },

    switchOrganization: (id) => {
      const { dataset, currentUserId, isAuthenticated } = get();
      if (!isAuthenticated || !getOrganizationMembership(dataset, currentUserId, id)) {
        return report('You do not have access to this organization.');
      }
      changeSessionOptimistic(currentUserId, id);
      syncWithServer(async () => {
        const payload = await dataService.api.switchOrganization(id);
        applyBootstrap(payload);
      }, 'You do not have access to this organization.');
      return true;
    },

    createOrganization: (details) => {
      const { dataset, currentUserId, isAuthenticated } = get();
      if (!isAuthenticated || !currentUserId || !details.name.trim()) {
        return report('Enter an organization name.');
      }
      const { org, member, workspace, next } = addOrganization(dataset, currentUserId, details);
      applyDataset(next);
      changeSessionOptimistic(currentUserId, org.id);
      syncWithServer(async () => {
        const payload = await dataService.api.createOrganization({
          id: org.id,
          workspaceId: workspace.id,
          membershipId: member.id,
          name: org.name,
          description: org.description,
        });
        applyBootstrap(payload);
      }, 'Could not create organization.');
      return true;
    },

    joinOrganization: (id) => {
      const { dataset, currentUserId, isAuthenticated } = get();
      const invitation = dataset.memberships.find(
        (member) => member.organizationId === id && member.userId === currentUserId && member.status === 'invited',
      );
      const org = dataset.organizations.find((entry) => entry.id === id && entry.status === 'active');
      if (!isAuthenticated || !currentUserId || !invitation || !org) {
        return report('You need an invitation to join this organization.');
      }
      const memberships = dataset.memberships.map((member): Membership =>
        member === invitation ? { ...member, status: 'active', joinedAt: new Date().toISOString() } : member,
      );
      applyDataset({ ...dataset, memberships });
      changeSessionOptimistic(currentUserId, id);
      syncWithServer(async () => {
        const payload = await dataService.api.joinOrganization(id);
        applyBootstrap(payload);
      }, 'Could not join organization.');
      return true;
    },

    updateOrganization: (details, settings) => {
      const context = tenant();
      if (context?.role !== 'admin' || !details.name.trim()) {
        return report('Organization settings could not be saved.');
      }
      const { dataset, org } = context;
      const updatedSettings = {
        ...org.settings,
        allowMemberInvites: settings.allowMemberInvites,
      };
      const updated: Organization = {
        ...org,
        name: details.name.trim(),
        description: details.description.trim(),
        settings: updatedSettings,
      };
      applyDataset({
        ...dataset,
        organizations: dataset.organizations.map((entry) => (entry === org ? updated : entry)),
      });
      syncWithServer(
        async () => {
          const { organization } = await dataService.api.updateOrganization(
            org.id,
            { name: updated.name, description: updated.description },
            updatedSettings,
          );
          const current = get().dataset;
          applyDataset({
            ...current,
            organizations: current.organizations.map((entry) =>
              entry.id === organization.id ? organization : entry,
            ),
          });
        },
        'Organization settings could not be saved.',
        'Organization settings saved.',
      );
      return true;
    },

    updateCurrentUser: (details) => {
      const { dataset, currentUserId, isAuthenticated } = get();
      const account = cleanAccount(details);
      if (!isAuthenticated || !currentUserId || !account.name || !account.email) {
        return report('Enter a name and email.');
      }
      if (dataset.users.some((user) => user.id !== currentUserId && user.email.toLowerCase() === account.email)) {
        return report('This email is already in use.');
      }
      applyDataset({
        ...dataset,
        users: dataset.users.map((user) => (user.id === currentUserId ? { ...user, ...account } : user)),
      });
      syncWithServer(
        async () => {
          const { user } = await dataService.api.updateCurrentUser(account);
          const current = get().dataset;
          applyDataset({
            ...current,
            users: current.users.map((entry) => (entry.id === user.id ? user : entry)),
          });
        },
        'Account could not be saved.',
        'Account saved.',
      );
      return true;
    },

    createWorkspace: (details) => {
      const context = tenant();
      if (!context || !canManageWork(context.role) || !details.name.trim()) {
        return report('Workspace could not be created.');
      }
      const { dataset, org, userId } = context;
      const workspace: Workspace = {
        ...details,
        name: details.name.trim(),
        description: details.description.trim(),
        id: generateId('ws'),
        organizationId: org.id,
        adminUserId: userId,
        memberIds: [userId],
        createdAt: new Date().toISOString(),
      };
      applyDataset({ ...dataset, workspaces: [...dataset.workspaces, workspace] });
      syncWithServer(
        async () => {
          const { workspace: saved } = await dataService.api.createWorkspace(org.id, {
            id: workspace.id,
            name: workspace.name,
            description: workspace.description,
            isPrivate: workspace.isPrivate,
          });
          const current = get().dataset;
          applyDataset({
            ...current,
            workspaces: current.workspaces.map((item) => (item.id === saved.id ? saved : item)),
          });
        },
        'Workspace could not be created.',
        'Workspace created.',
      );
      return true;
    },

    updateWorkspace: (id, details) => {
      const context = tenant();
      if (!context || !canManageWork(context.role) || !details.name.trim()) {
        return report('Workspace could not be saved.');
      }
      const { dataset, org } = context;
      const workspace = dataset.workspaces.find((item) => item.id === id && item.organizationId === org.id);
      if (!workspace) return report('Workspace could not be found.');
      const updated: Workspace = {
        ...workspace,
        name: details.name.trim(),
        description: details.description.trim(),
        isPrivate: details.isPrivate,
      };
      applyDataset({
        ...dataset,
        workspaces: dataset.workspaces.map((item) => (item === workspace ? updated : item)),
      });
      syncWithServer(
        async () => {
          const { workspace: saved } = await dataService.api.updateWorkspace(org.id, id, {
            name: updated.name,
            description: updated.description,
            isPrivate: updated.isPrivate,
          });
          const current = get().dataset;
          applyDataset({
            ...current,
            workspaces: current.workspaces.map((item) => (item.id === saved.id ? saved : item)),
          });
        },
        'Workspace could not be saved.',
        'Workspace saved.',
      );
      return true;
    },

    deleteWorkspace: (id) => {
      const context = tenant();
      if (!context || !canManageWork(context.role)) {
        return report('You cannot delete this workspace.');
      }
      const { dataset, org } = context;
      const workspace = dataset.workspaces.find((item) => item.id === id && item.organizationId === org.id);
      if (!workspace) return report('Workspace could not be found.');
      const outsideWorkspace = (item: { organizationId: string; workspaceId: string | null }) =>
        item.organizationId !== org.id || item.workspaceId !== id;
      const projectsToDelete = new Set(
        dataset.projects.filter((item) => !outsideWorkspace(item)).map((item) => item.id),
      );
      applyDataset({
        ...dataset,
        workspaces: dataset.workspaces.filter((item) => item !== workspace),
        projects: dataset.projects.filter(outsideWorkspace),
        tasks: dataset.tasks.filter(
          (item) =>
            outsideWorkspace(item) && !(item.organizationId === org.id && projectsToDelete.has(item.projectId)),
        ),
        memberships: dataset.memberships.map((member) =>
          member.organizationId === org.id
            ? { ...member, workspaceIds: member.workspaceIds.filter((workspaceId) => workspaceId !== id) }
            : member,
        ),
        documents: dataset.documents?.filter(outsideWorkspace),
        announcements: dataset.announcements?.filter(outsideWorkspace),
      });
      syncWithServer(
        async () => {
          await dataService.api.deleteWorkspace(org.id, id);
        },
        'Workspace could not be deleted.',
        'Workspace deleted.',
      );
      return true;
    },

    createProject: (details) => {
      const context = tenant();
      if (!context || !canManageWork(context.role) || !details.name.trim()) {
        report('Project could not be created.');
        return null;
      }
      const { dataset, org } = context;
      if (!dataset.workspaces.some((item) => item.id === details.workspaceId && item.organizationId === org.id)) {
        report('Choose a workspace in this organization.');
        return null;
      }
      const project: Project = {
        id: generateId('prj'),
        organizationId: org.id,
        workspaceId: details.workspaceId,
        name: details.name.trim(),
        description: details.description.trim(),
        createdAt: new Date().toISOString(),
      };
      applyDataset({ ...dataset, projects: [...dataset.projects, project] });
      syncWithServer(
        async () => {
          const { project: saved } = await dataService.api.createProject(org.id, {
            id: project.id,
            workspaceId: project.workspaceId,
            name: project.name,
            description: project.description,
          });
          const current = get().dataset;
          applyDataset({
            ...current,
            projects: current.projects.map((item) => (item.id === saved.id ? saved : item)),
          });
        },
        'Project could not be created.',
        'Project created.',
      );
      return project;
    },

    createTask: (projectId, details) => {
      const context = tenant();
      if (!context || !canManageWork(context.role) || !details.title.trim()) {
        return report('Task could not be created.');
      }
      const { dataset, org } = context;
      const project = dataset.projects.find((item) => item.id === projectId && item.organizationId === org.id);
      if (!project || !activeAssignee(dataset, org.id, details.assigneeId)) {
        return report('Choose a project and assignee from this organization.');
      }
      const now = new Date().toISOString();
      const task: Task = {
        id: generateId('tsk'),
        organizationId: org.id,
        projectId,
        workspaceId: project.workspaceId,
        title: details.title.trim(),
        description: details.description.trim(),
        assigneeId: details.assigneeId,
        dueDate: details.dueDate,
        status: 'todo',
        createdAt: now,
        updatedAt: now,
      };
      applyDataset({ ...dataset, tasks: [...dataset.tasks, task] });
      syncWithServer(
        async () => {
          const { task: saved } = await dataService.api.createTask(org.id, projectId, {
            id: task.id,
            title: task.title,
            description: task.description,
            assigneeId: task.assigneeId,
            dueDate: task.dueDate,
          });
          const current = get().dataset;
          applyDataset({
            ...current,
            tasks: current.tasks.map((item) => (item.id === saved.id ? saved : item)),
          });
        },
        'Task could not be created.',
        'Task created.',
      );
      return true;
    },

    updateTask: (id, details) => {
      const context = tenant();
      if (!context || !canManageWork(context.role) || !details.title.trim()) {
        return report('Task could not be saved.');
      }
      const { dataset, org } = context;
      const task = dataset.tasks.find((item) => item.id === id && item.organizationId === org.id);
      if (!task || !activeAssignee(dataset, org.id, details.assigneeId)) {
        return report('Choose an assignee from this organization.');
      }
      const updated: Task = {
        ...task,
        title: details.title.trim(),
        description: details.description.trim(),
        dueDate: details.dueDate,
        assigneeId: details.assigneeId,
        updatedAt: new Date().toISOString(),
      };
      applyDataset({
        ...dataset,
        tasks: dataset.tasks.map((item) => (item === task ? updated : item)),
      });
      syncWithServer(
        async () => {
          const { task: saved } = await dataService.api.updateTask(org.id, id, {
            title: updated.title,
            description: updated.description,
            assigneeId: updated.assigneeId,
            dueDate: updated.dueDate,
          });
          const current = get().dataset;
          applyDataset({
            ...current,
            tasks: current.tasks.map((item) => (item.id === saved.id ? saved : item)),
          });
        },
        'Task could not be saved.',
        'Task saved.',
      );
      return true;
    },

    moveTask: (id, status) => {
      const context = tenant();
      if (!context || !Object.hasOwn(TASK_STATUS_LABELS, status)) {
        return report('Task status could not be saved.');
      }
      const { dataset, org, role, userId } = context;
      const task = dataset.tasks.find((item) => item.id === id && item.organizationId === org.id);
      if (!task || (!canManageWork(role) && task.assigneeId !== userId)) {
        return report('You cannot update this task.');
      }
      applyDataset({
        ...dataset,
        tasks: dataset.tasks.map((item) =>
          item === task ? { ...item, status, updatedAt: new Date().toISOString() } : item,
        ),
      });
      syncWithServer(async () => {
        const { task: saved } = await dataService.api.moveTask(org.id, id, status);
        const current = get().dataset;
        applyDataset({
          ...current,
          tasks: current.tasks.map((item) => (item.id === saved.id ? saved : item)),
        });
      }, 'Task status could not be saved.');
      return true;
    },

    inviteMember: (details, role) => {
      const context = tenant();
      const account = cleanAccount(details);
      if (
        context?.role !== 'admin' ||
        !context.org.settings.allowMemberInvites ||
        !account.name ||
        !account.email ||
        !['admin', 'manager', 'member'].includes(role)
      ) {
        return report('Invitation could not be created.');
      }
      const { dataset, org } = context;
      const existing = dataset.users.find((user) => user.email.toLowerCase() === account.email);
      const user = existing ?? createUser(account);
      const previous = dataset.memberships.find(
        (member) => member.organizationId === org.id && member.userId === user.id,
      );
      if (previous && previous.status !== 'inactive') {
        return report('This person is already a member or has an invitation.');
      }
      const invitation = createMembership(org.id, user.id, role, 'invited');
      applyDataset({
        ...dataset,
        users: existing ? dataset.users : [...dataset.users, user],
        memberships: [...dataset.memberships.filter((member) => member !== previous), invitation],
      });
      syncWithServer(
        async () => {
          const saved = await dataService.api.inviteMember(org.id, {
            id: invitation.id,
            userId: user.id,
            name: account.name,
            email: account.email,
            role,
          });
          const current = get().dataset;
          const nextUsers = current.users.some((u) => u.id === saved.user.id)
            ? current.users.map((u) => (u.id === saved.user.id ? saved.user : u))
            : [...current.users.filter((u) => u.id !== user.id), saved.user];
          const nextMemberships = current.memberships.map((m) =>
            m.id === invitation.id || m.id === saved.membership.id ? saved.membership : m,
          );
          applyDataset({ ...current, users: nextUsers, memberships: nextMemberships });
        },
        'Invitation could not be created.',
        'Invitation created.',
      );
      return true;
    },

    updateMembership: (id, role) => {
      const context = tenant();
      if (context?.role !== 'admin' || !['admin', 'manager', 'member'].includes(role)) {
        return report('Role could not be saved.');
      }
      const { dataset, org, userId } = context;
      const member = dataset.memberships.find(
        (item) => item.id === id && item.organizationId === org.id && item.status !== 'inactive',
      );
      if (!member || member.userId === userId) {
        return report('Another admin can change your role.');
      }
      applyDataset({
        ...dataset,
        memberships: dataset.memberships.map((item) => (item === member ? { ...item, role } : item)),
      });
      syncWithServer(
        async () => {
          const { membership: saved } = await dataService.api.updateMembership(org.id, id, role);
          const current = get().dataset;
          applyDataset({
            ...current,
            memberships: current.memberships.map((item) => (item.id === saved.id ? saved : item)),
          });
        },
        'Role could not be saved.',
        'Role saved.',
      );
      return true;
    },

    removeMember: (id) => {
      const context = tenant();
      if (context?.role !== 'admin') return report('You cannot remove members.');
      const { dataset, org, userId } = context;
      const member = dataset.memberships.find(
        (item) => item.id === id && item.organizationId === org.id && item.status !== 'inactive',
      );
      if (!member || member.userId === userId) {
        return report('Another admin can remove your membership.');
      }
      applyDataset({
        ...dataset,
        memberships: dataset.memberships.filter((item) => item !== member),
        tasks: dataset.tasks.map((task) =>
          task.organizationId === org.id && task.assigneeId === member.userId ? { ...task, assigneeId: '' } : task,
        ),
        workspaces: dataset.workspaces.map((workspace) =>
          workspace.organizationId === org.id
            ? {
                ...workspace,
                adminUserId: workspace.adminUserId === member.userId ? userId : workspace.adminUserId,
                memberIds: workspace.memberIds.filter((memberId) => memberId !== member.userId),
              }
            : workspace,
        ),
      });
      syncWithServer(
        async () => {
          await dataService.api.removeMember(org.id, id);
        },
        'Member could not be removed.',
        member.status === 'invited' ? 'Invitation canceled.' : 'Member removed.',
      );
      return true;
    },
  };
});
