export type Role = 'admin' | 'manager' | 'member';
export type OrganizationStatus = 'active' | 'suspended';
export type WorkspaceVisibility = 'public' | 'private';
export type MembershipStatus = 'active' | 'invited' | 'inactive';
export type TaskStatus = 'todo' | 'in_progress' | 'completed';

export interface Organization {
  id: string;
  name: string;
  description: string;
  status: OrganizationStatus;
  settings: {
    allowMemberInvites: boolean;
    defaultWorkspaceVisibility: WorkspaceVisibility;
  };
}

export interface User {
  id: string;
  name: string;
  email: string;
  avatarColor: string;
}

export interface UserRecord extends User {
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface Membership {
  id: string;
  organizationId: string;
  userId: string;
  role: Role;
  workspaceIds: string[];
  status: MembershipStatus;
  joinedAt: string;
}

export interface Workspace {
  id: string;
  organizationId: string;
  name: string;
  description: string;
  adminUserId: string;
  memberIds: string[];
  isPrivate: boolean;
  createdAt: string;
}

export interface Project {
  id: string;
  organizationId: string;
  workspaceId: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface Task {
  id: string;
  organizationId: string;
  workspaceId: string;
  projectId: string;
  title: string;
  description: string;
  assigneeId: string;
  status: TaskStatus;
  dueDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  organizationId: string;
  actorId: string;
  actorName: string;
  actionType: string;
  resourceType: string;
  resourceId: string;
  resourceName: string;
  details: string;
  timestamp: string;
}

export interface CloudSpaceDataset {
  organizations: Organization[];
  users: User[];
  memberships: Membership[];
  workspaces: Workspace[];
  projects: Project[];
  tasks: Task[];
  auditLogs: AuditLog[];
}

export interface SessionInfo {
  isAuthenticated: boolean;
  currentUserId: string | null;
  activeOrganizationId: string | null;
}

export interface AuthBootstrapPayload {
  session: SessionInfo;
  dataset: CloudSpaceDataset;
}

export interface AuthContext {
  sessionId: string;
  userId: string;
  user: User;
  activeOrganizationId: string | null;
}

export interface DocumentRecord {
  id: string;
  organizationId: string;
  workspaceId: string | null;
  projectId: string | null;
  taskId: string | null;
  uploadedBy: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageBackend: 's3' | 'local';
  bucketName: string;
  objectKey: string;
  createdAt: string;
}

export interface TenantContext {
  userId: string;
  user: User;
  organization: Organization;
  membership: Membership;
  role: Role;
}
