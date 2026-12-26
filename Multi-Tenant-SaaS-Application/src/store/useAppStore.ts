import { create } from 'zustand';
import type { CloudSpaceDataset } from '@/data/mockData';
import { canManageWork, TASK_STATUS_LABELS } from '@/lib/permissions';
import { generateId } from '@/lib/utils';
import { dataService, signedOut, type PersistedSession } from '@/services/dataService';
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

export function getOrganizationMembership(dataset: CloudSpaceDataset, userId: string | null, organizationId: string | null) {
  if (!userId || !dataset.organizations.some((org) => org.id === organizationId && org.status === 'active')) return;
  return dataset.memberships.find((member) =>
    member.organizationId === organizationId && member.userId === userId && member.status === 'active',
  );
}

function createMembership(organizationId: string, userId: string, role: Role, status: Membership['status']): Membership {
  return { id: generateId('mem'), organizationId, userId, role, status, workspaceIds: [], joinedAt: new Date().toISOString() };
}

function cleanAccount(details: AccountDetails) {
  return { name: details.name.trim(), email: details.email.trim().toLowerCase() };
}

function createUser(details: AccountDetails): User {
  return { ...details, id: generateId('usr'), avatarColor: '#315dc4' };
}

function addOrganization(dataset: CloudSpaceDataset, userId: string, details: OrganizationDetails) {
  const org: Organization = {
    id: generateId('org'), name: details.name.trim(), description: details.description.trim(), status: 'active',
    settings: { allowMemberInvites: true, defaultWorkspaceVisibility: 'public' },
  };
  const member = createMembership(org.id, userId, 'admin', 'active');
  const workspace: Workspace = {
    id: generateId('ws'), organizationId: org.id, adminUserId: userId, name: 'General',
    description: 'A shared workspace for your team.', isPrivate: false, memberIds: [userId], createdAt: member.joinedAt,
  };
  member.workspaceIds = [workspace.id];
  return {
    org,
    next: {
      ...dataset, organizations: [...dataset.organizations, org],
      memberships: [...dataset.memberships, member], workspaces: [...dataset.workspaces, workspace],
    },
  };
}

const initialDataset = dataService.loadDataset();
const storedSession = dataService.loadSession();
const initialSession = storedSession.isAuthenticated && initialDataset.users.some((user) => user.id === storedSession.currentUserId)
  ? { ...storedSession, activeOrganizationId: getOrganizationMembership(initialDataset, storedSession.currentUserId, storedSession.activeOrganizationId)?.organizationId ?? null }
  : signedOut;
const initialTheme = dataService.loadTheme();

if (typeof document !== 'undefined') {
  document.documentElement.classList.toggle('dark', initialTheme === 'dark');
}

export const useAppStore = create<AppState>((set, get) => {
  function report(title: string) {
    get().addToast({ title, variant: 'error' });
    return false;
  }

  function commit(dataset: CloudSpaceDataset) {
    if (!dataService.saveDataset(dataset)) return report('Could not save to browser storage.');
    set({ dataset });
    return true;
  }

  function changeSession(userId: string | null, organizationId: string | null) {
    const session = { isAuthenticated: Boolean(userId), currentUserId: userId, activeOrganizationId: organizationId };
    dataService.saveSession(session);
    set({ ...session, toasts: [] });
    return true;
  }

  function tenant() {
    const { dataset, currentUserId, activeOrganizationId, isAuthenticated } = get();
    if (!isAuthenticated) return;
    const membership = getOrganizationMembership(dataset, currentUserId, activeOrganizationId);
    if (!membership) return;
    const org = dataset.organizations.find(({ id }) => id === membership.organizationId);
    if (org) return { dataset, org, role: membership.role, userId: membership.userId };
  }

  function saveChange(
    next: CloudSpaceDataset, orgId: string, userId: string, actionType: string,
    resource: { id: string; name: string }, message?: string,
  ) {
    const audit = {
      id: generateId('aud'), organizationId: orgId, actorId: userId,
      actorName: next.users.find((user) => user.id === userId)?.name ?? 'User',
      actionType, resourceType: actionType.split('.')[0], resourceId: resource.id, resourceName: resource.name,
      details: message ?? actionType, timestamp: new Date().toISOString(),
    };
    if (!commit({ ...next, auditLogs: [audit, ...next.auditLogs] })) return false;
    if (message) get().addToast({ title: message, variant: 'success' });
    return true;
  }

  function activeAssignee(dataset: CloudSpaceDataset, orgId: string, userId: string) {
    return !userId || Boolean(getOrganizationMembership(dataset, userId, orgId));
  }

  function replaceTask(dataset: CloudSpaceDataset, task: Task, updated: Task, action: string, userId: string, message?: string) {
    return saveChange({
      ...dataset, tasks: dataset.tasks.map((item) => item === task ? { ...updated, updatedAt: new Date().toISOString() } : item),
    }, task.organizationId, userId, action, { id: task.id, name: updated.title }, message);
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
      const { dataset } = get();
      const user = dataset.users.find((entry) => entry.email.toLowerCase() === email.trim().toLowerCase());
      if (!user) return report('No account found for that email.');
      const org = dataset.organizations.find((entry) => getOrganizationMembership(dataset, user.id, entry.id));
      return changeSession(user.id, org?.id ?? null);
    },
    tryDemo: () => {
      const { dataset } = get();
      const demo = dataset.users.find((user) => user.id === 'usr_alex');
      if (!demo) return report('The sample account is unavailable.');
      return get().login(demo.email);
    },
    signup: (details, organizationName) => {
      const { dataset, isAuthenticated } = get();
      const account = cleanAccount(details);
      if (isAuthenticated || !account.name || !account.email || !organizationName.trim()) return report('Complete all fields to continue.');
      if (dataset.users.some((user) => user.email.toLowerCase() === account.email)) return report('This email already has an account or invitation. Sign in to continue.');
      const user = createUser(account);
      const { org, next } = addOrganization({ ...dataset, users: [...dataset.users, user] }, user.id, { name: organizationName, description: '' });
      if (!saveChange(next, org.id, user.id, 'org.created', org)) return false;
      return changeSession(user.id, org.id);
    },
    logout: () => { changeSession(null, null); },
    switchOrganization: (id) => {
      const { dataset, currentUserId, isAuthenticated } = get();
      if (!isAuthenticated || !getOrganizationMembership(dataset, currentUserId, id)) return report('You do not have access to this organization.');
      return changeSession(currentUserId, id);
    },
    createOrganization: (details) => {
      const { dataset, currentUserId, isAuthenticated } = get();
      if (!isAuthenticated || !currentUserId || !details.name.trim()) return report('Enter an organization name.');
      const { org, next } = addOrganization(dataset, currentUserId, details);
      if (!saveChange(next, org.id, currentUserId, 'org.created', org)) return false;
      return changeSession(currentUserId, org.id);
    },
    joinOrganization: (id) => {
      const { dataset, currentUserId, isAuthenticated } = get();
      const invitation = dataset.memberships.find((member) => member.organizationId === id && member.userId === currentUserId && member.status === 'invited');
      const org = dataset.organizations.find((entry) => entry.id === id && entry.status === 'active');
      if (!isAuthenticated || !currentUserId || !invitation || !org) return report('You need an invitation to join this organization.');
      const memberships = dataset.memberships.map((member): Membership => member === invitation
        ? { ...member, status: 'active', joinedAt: new Date().toISOString() }
        : member);
      if (!saveChange({ ...dataset, memberships }, id, currentUserId, 'member.joined', org)) return false;
      return changeSession(currentUserId, id);
    },
    updateOrganization: (details, settings) => {
      const context = tenant();
      if (context?.role !== 'admin' || !details.name.trim()) return report('Organization settings could not be saved.');
      const { dataset, org, userId } = context;
      const updated = {
        ...org, name: details.name.trim(), description: details.description.trim(),
        settings: { ...org.settings, allowMemberInvites: settings.allowMemberInvites },
      };
      return saveChange({ ...dataset, organizations: dataset.organizations.map((entry) => entry === org ? updated : entry) },
        org.id, userId, 'org.updated', updated, 'Organization settings saved.');
    },
    updateCurrentUser: (details) => {
      const { dataset, currentUserId, isAuthenticated } = get();
      const account = cleanAccount(details);
      if (!isAuthenticated || !currentUserId || !account.name || !account.email) return report('Enter a name and email.');
      if (dataset.users.some((user) => user.id !== currentUserId && user.email.toLowerCase() === account.email)) return report('This email is already in use.');
      if (!commit({ ...dataset, users: dataset.users.map((user) => user.id === currentUserId ? { ...user, ...account } : user) })) return false;
      get().addToast({ title: 'Account saved.', variant: 'success' });
      return true;
    },

    createWorkspace: (details) => {
      const context = tenant();
      if (!context || !canManageWork(context.role) || !details.name.trim()) return report('Workspace could not be created.');
      const { dataset, org, userId } = context;
      const workspace: Workspace = {
        ...details, name: details.name.trim(), description: details.description.trim(), id: generateId('ws'),
        organizationId: org.id, adminUserId: userId, memberIds: [userId], createdAt: new Date().toISOString(),
      };
      return saveChange({ ...dataset, workspaces: [...dataset.workspaces, workspace] }, org.id, userId,
        'workspace.created', workspace, 'Workspace created.');
    },
    updateWorkspace: (id, details) => {
      const context = tenant();
      if (!context || !canManageWork(context.role) || !details.name.trim()) return report('Workspace could not be saved.');
      const { dataset, org, userId } = context;
      const workspace = dataset.workspaces.find((item) => item.id === id && item.organizationId === org.id);
      if (!workspace) return report('Workspace could not be found.');
      const updated = { ...workspace, name: details.name.trim(), description: details.description.trim(), isPrivate: details.isPrivate };
      return saveChange({ ...dataset, workspaces: dataset.workspaces.map((item) => item === workspace ? updated : item) },
        org.id, userId, 'workspace.updated', updated, 'Workspace saved.');
    },
    deleteWorkspace: (id) => {
      const context = tenant();
      if (!context || !canManageWork(context.role)) return report('You cannot delete this workspace.');
      const { dataset, org, userId } = context;
      const workspace = dataset.workspaces.find((item) => item.id === id && item.organizationId === org.id);
      if (!workspace) return report('Workspace could not be found.');
      const outsideWorkspace = (item: { organizationId: string; workspaceId: string | null }) =>
        item.organizationId !== org.id || item.workspaceId !== id;
      const projectsToDelete = new Set(dataset.projects.filter((item) => !outsideWorkspace(item)).map((item) => item.id));
      return saveChange({
        ...dataset, workspaces: dataset.workspaces.filter((item) => item !== workspace),
        projects: dataset.projects.filter(outsideWorkspace),
        tasks: dataset.tasks.filter((item) => outsideWorkspace(item) && !(item.organizationId === org.id && projectsToDelete.has(item.projectId))),
        memberships: dataset.memberships.map((member) => member.organizationId === org.id
          ? { ...member, workspaceIds: member.workspaceIds.filter((workspaceId) => workspaceId !== id) }
          : member),
        documents: dataset.documents?.filter(outsideWorkspace),
        announcements: dataset.announcements?.filter(outsideWorkspace),
      }, org.id, userId, 'workspace.deleted', workspace, 'Workspace deleted.');
    },
    createProject: (details) => {
      const context = tenant();
      if (!context || !canManageWork(context.role) || !details.name.trim()) {
        report('Project could not be created.');
        return null;
      }
      const { dataset, org, userId } = context;
      if (!dataset.workspaces.some((item) => item.id === details.workspaceId && item.organizationId === org.id)) {
        report('Choose a workspace in this organization.');
        return null;
      }
      const project: Project = {
        id: generateId('prj'), organizationId: org.id, workspaceId: details.workspaceId, name: details.name.trim(),
        description: details.description.trim(), createdAt: new Date().toISOString(),
      };
      return saveChange({ ...dataset, projects: [...dataset.projects, project] }, org.id, userId,
        'project.created', project, 'Project created.') ? project : null;
    },
    createTask: (projectId, details) => {
      const context = tenant();
      if (!context || !canManageWork(context.role) || !details.title.trim()) return report('Task could not be created.');
      const { dataset, org, userId } = context;
      const project = dataset.projects.find((item) => item.id === projectId && item.organizationId === org.id);
      if (!project || !activeAssignee(dataset, org.id, details.assigneeId)) return report('Choose a project and assignee from this organization.');
      const now = new Date().toISOString();
      const task: Task = {
        id: generateId('tsk'), organizationId: org.id, projectId, workspaceId: project.workspaceId,
        title: details.title.trim(), description: details.description.trim(), assigneeId: details.assigneeId,
        dueDate: details.dueDate, status: 'todo', createdAt: now, updatedAt: now,
      };
      return saveChange({ ...dataset, tasks: [...dataset.tasks, task] }, org.id, userId,
        'task.created', { id: task.id, name: task.title }, 'Task created.');
    },
    updateTask: (id, details) => {
      const context = tenant();
      if (!context || !canManageWork(context.role) || !details.title.trim()) return report('Task could not be saved.');
      const { dataset, org, userId } = context;
      const task = dataset.tasks.find((item) => item.id === id && item.organizationId === org.id);
      if (!task || !activeAssignee(dataset, org.id, details.assigneeId)) return report('Choose an assignee from this organization.');
      return replaceTask(dataset, task, {
        ...task, title: details.title.trim(), description: details.description.trim(), dueDate: details.dueDate, assigneeId: details.assigneeId,
      }, 'task.updated', userId, 'Task saved.');
    },
    moveTask: (id, status) => {
      const context = tenant();
      if (!context || !Object.hasOwn(TASK_STATUS_LABELS, status)) return report('Task status could not be saved.');
      const { dataset, org, role, userId } = context;
      const task = dataset.tasks.find((item) => item.id === id && item.organizationId === org.id);
      if (!task || (!canManageWork(role) && task.assigneeId !== userId)) return report('You cannot update this task.');
      return replaceTask(dataset, task, { ...task, status }, 'task.updated', userId);
    },

    inviteMember: (details, role) => {
      const context = tenant();
      const account = cleanAccount(details);
      if (context?.role !== 'admin' || !context.org.settings.allowMemberInvites || !account.name || !account.email ||
          !['admin', 'manager', 'member'].includes(role)) return report('Invitation could not be created.');
      const { dataset, org, userId } = context;
      const existing = dataset.users.find((user) => user.email.toLowerCase() === account.email);
      const user = existing ?? createUser(account);
      const previous = dataset.memberships.find((member) => member.organizationId === org.id && member.userId === user.id);
      if (previous && previous.status !== 'inactive') return report('This person is already a member or has an invitation.');
      const invitation = createMembership(org.id, user.id, role, 'invited');
      return saveChange({
        ...dataset, users: existing ? dataset.users : [...dataset.users, user],
        memberships: [...dataset.memberships.filter((member) => member !== previous), invitation],
      }, org.id, userId, 'member.invited', user, 'Invitation created in this browser.');
    },
    updateMembership: (id, role) => {
      const context = tenant();
      if (context?.role !== 'admin' || !['admin', 'manager', 'member'].includes(role)) return report('Role could not be saved.');
      const { dataset, org, userId } = context;
      const member = dataset.memberships.find((item) => item.id === id && item.organizationId === org.id && item.status !== 'inactive');
      if (!member || member.userId === userId) return report('Another admin can change your role.');
      return saveChange({
        ...dataset, memberships: dataset.memberships.map((item) => item === member ? { ...item, role } : item),
      }, org.id, userId, 'member.role_changed', { id, name: dataset.users.find((user) => user.id === member.userId)?.name ?? 'Member' }, 'Role saved.');
    },
    removeMember: (id) => {
      const context = tenant();
      if (context?.role !== 'admin') return report('You cannot remove members.');
      const { dataset, org, userId } = context;
      const member = dataset.memberships.find((item) => item.id === id && item.organizationId === org.id && item.status !== 'inactive');
      if (!member || member.userId === userId) return report('Another admin can remove your membership.');
      return saveChange({
        ...dataset, memberships: dataset.memberships.filter((item) => item !== member),
        tasks: dataset.tasks.map((task) => task.organizationId === org.id && task.assigneeId === member.userId ? { ...task, assigneeId: '' } : task),
        workspaces: dataset.workspaces.map((workspace) => workspace.organizationId === org.id ? {
          ...workspace,
          adminUserId: workspace.adminUserId === member.userId ? userId : workspace.adminUserId,
          memberIds: workspace.memberIds.filter((memberId) => memberId !== member.userId),
        } : workspace),
      }, org.id, userId, 'member.removed', { id, name: dataset.users.find((user) => user.id === member.userId)?.name ?? 'Member' },
      member.status === 'invited' ? 'Invitation canceled.' : 'Member removed.');
    },
  };
});
