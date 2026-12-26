export type Role = 'admin' | 'manager' | 'member';

export interface Organization {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'suspended';
  settings: {
    allowMemberInvites: boolean;
    defaultWorkspaceVisibility: 'public' | 'private';
  };
}

export interface User {
  id: string;
  name: string;
  email: string;
  avatarColor: string;
}

export interface Membership {
  id: string;
  organizationId: string;
  userId: string;
  role: Role;
  workspaceIds: string[];
  status: 'active' | 'invited' | 'inactive';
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

export type TaskStatus = 'todo' | 'in_progress' | 'completed';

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
