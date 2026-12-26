import type { AuditLog, Membership, Organization, Project, Task, User, Workspace } from '@/types';

type LegacyWorkspaceItem = { organizationId: string; workspaceId: string | null };

export interface CloudSpaceDataset {
  organizations: Organization[];
  users: User[];
  memberships: Membership[];
  workspaces: Workspace[];
  projects: Project[];
  tasks: Task[];
  auditLogs: AuditLog[];
  documents?: LegacyWorkspaceItem[];
  announcements?: LegacyWorkspaceItem[];
}

export function createInitialDataset(): CloudSpaceDataset {
  const createdAt = '2026-12-01T09:00:00Z';
  const tech = 'org_nexus';
  const creative = 'org_horizon';
  const organizations: Organization[] = [
    { id: tech, name: 'Tech Solutions', description: 'A small team building websites and apps.' },
    { id: creative, name: 'Creative Studio', description: 'A design and marketing team.' },
  ].map((org) => ({
    ...org, status: 'active', settings: { allowMemberInvites: true, defaultWorkspaceVisibility: 'public' },
  }));

  const users: User[] = [
    { id: 'usr_alex', name: 'Alex Rivera', email: 'alex@nexustech.io', avatarColor: '#315dc4' },
    { id: 'usr_maya', name: 'Maya Lin', email: 'maya@nexustech.io', avatarColor: '#8755bb' },
    { id: 'usr_liam', name: 'Liam O’Connor', email: 'liam@nexustech.io', avatarColor: '#087b70' },
    { id: 'usr_priya', name: 'Priya Nair', email: 'priya@nexustech.io', avatarColor: '#a35438' },
    { id: 'usr_elena', name: 'Elena Rossi', email: 'elena@creativestudio.example', avatarColor: '#8055b2' },
    { id: 'usr_noah', name: 'Noah Tan', email: 'noah@creativestudio.example', avatarColor: '#257782' },
  ];

  const member = (organizationId: string, userId: string, role: Membership['role']): Membership => ({
    id: `${organizationId}_${userId}`, organizationId, userId, role, status: 'active', workspaceIds: [], joinedAt: createdAt,
  });
  const memberships = [
    member(tech, 'usr_alex', 'admin'), member(tech, 'usr_maya', 'manager'),
    member(tech, 'usr_liam', 'member'), member(tech, 'usr_priya', 'member'),
    member(creative, 'usr_alex', 'admin'), member(creative, 'usr_elena', 'manager'),
    member(creative, 'usr_noah', 'member'),
  ];

  const workspace = (organizationId: string, id: string, name: string, description: string): Workspace => ({
    id, organizationId, name, description, adminUserId: 'usr_alex', memberIds: ['usr_alex'], isPrivate: false, createdAt,
  });
  const workspaces = [
    workspace(tech, 'ws_nx_eng', 'Product Development', 'Build and improve our websites and apps.'),
    workspace(tech, 'ws_nx_des', 'Design', 'Plan layouts, mockups, and design reviews.'),
    workspace(tech, 'ws_nx_mkt', 'Marketing', 'Plan launches and share updates with customers.'),
    workspace(creative, 'ws_hz_ops', 'Client Projects', 'Organize design and campaign work for clients.'),
  ];

  const project = (space: Workspace, id: string, name: string, description: string): Project => ({
    id, organizationId: space.organizationId, workspaceId: space.id, name, description, createdAt,
  });
  const website = project(workspaces[0], 'prj_nx_1', 'Website Development', 'Give the company website a fresh look.');
  const app = project(workspaces[0], 'prj_nx_2', 'Mobile App Development', 'Build the first version of our mobile app.');
  const launch = project(workspaces[2], 'prj_nx_4', 'Product Launch', 'Prepare the materials for our next launch.');
  const campaign = project(workspaces[3], 'prj_hz_1', 'Marketing Campaign', 'Plan a spring campaign for a local business.');

  const task = (project: Project, id: string, title: string, assigneeId: string, status: Task['status']): Task => ({
    id, organizationId: project.organizationId, workspaceId: project.workspaceId, projectId: project.id,
    title, description: '', assigneeId, status, dueDate: '', createdAt, updatedAt: createdAt,
  });

  return {
    organizations, users, memberships, workspaces, projects: [website, app, launch, campaign],
    tasks: [
      task(website, 'tsk_nx_1', 'Draft the homepage layout', 'usr_maya', 'in_progress'),
      task(website, 'tsk_nx_2', 'Write the About page', 'usr_liam', 'todo'),
      task(website, 'tsk_nx_3', 'Review the website brief', 'usr_alex', 'completed'),
      task(app, 'tsk_nx_5', 'Sketch the sign-in screen', 'usr_priya', 'in_progress'),
      task(app, 'tsk_nx_6', 'Test the onboarding screens', 'usr_alex', 'todo'),
      task(launch, 'tsk_nx_10', 'Write the launch email', 'usr_liam', 'todo'),
      task(campaign, 'tsk_hz_1', 'Draft social media posts', 'usr_elena', 'in_progress'),
      task(campaign, 'tsk_hz_2', 'Review campaign artwork', 'usr_noah', 'todo'),
    ],
    auditLogs: [],
  };
}
