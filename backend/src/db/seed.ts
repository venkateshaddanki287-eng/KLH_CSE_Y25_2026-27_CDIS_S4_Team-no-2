import { hashPassword } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import type { SqlDatabase } from './types.js';

export async function seedDatabase(
  db: SqlDatabase,
  demoPassword: string,
  options: { force?: boolean } = {},
): Promise<boolean> {
  if (!options.force) {
    const existing = await db.queryOne<{ count: number | string }>('SELECT COUNT(*) AS count FROM users');
    const count = Number(existing?.count ?? 0);
    if (count > 0) return false;
  }

  const createdAt = '2026-12-01T09:00:00Z';
  const passwordHash = hashPassword(demoPassword);

  const tech = 'org_nexus';
  const creative = 'org_horizon';

  const organizations = [
    { id: tech, name: 'Tech Solutions', description: 'A small team building websites and apps.' },
    { id: creative, name: 'Creative Studio', description: 'A design and marketing team.' },
  ];

  const users = [
    { id: 'usr_alex', name: 'Alex Rivera', email: 'alex@nexustech.io', avatarColor: '#315dc4' },
    { id: 'usr_maya', name: 'Maya Lin', email: 'maya@nexustech.io', avatarColor: '#8755bb' },
    { id: 'usr_liam', name: 'Liam O’Connor', email: 'liam@nexustech.io', avatarColor: '#087b70' },
    { id: 'usr_priya', name: 'Priya Nair', email: 'priya@nexustech.io', avatarColor: '#a35438' },
    { id: 'usr_elena', name: 'Elena Rossi', email: 'elena@creativestudio.example', avatarColor: '#8055b2' },
    { id: 'usr_noah', name: 'Noah Tan', email: 'noah@creativestudio.example', avatarColor: '#257782' },
  ];

  const memberships = [
    { id: `${tech}_usr_alex`, orgId: tech, userId: 'usr_alex', role: 'admin' },
    { id: `${tech}_usr_maya`, orgId: tech, userId: 'usr_maya', role: 'manager' },
    { id: `${tech}_usr_liam`, orgId: tech, userId: 'usr_liam', role: 'member' },
    { id: `${tech}_usr_priya`, orgId: tech, userId: 'usr_priya', role: 'member' },
    { id: `${creative}_usr_alex`, orgId: creative, userId: 'usr_alex', role: 'admin' },
    { id: `${creative}_usr_elena`, orgId: creative, userId: 'usr_elena', role: 'manager' },
    { id: `${creative}_usr_noah`, orgId: creative, userId: 'usr_noah', role: 'member' },
  ];

  const workspaces = [
    { id: 'ws_nx_eng', orgId: tech, name: 'Product Development', description: 'Build and improve our websites and apps.' },
    { id: 'ws_nx_des', orgId: tech, name: 'Design', description: 'Plan layouts, mockups, and design reviews.' },
    { id: 'ws_nx_mkt', orgId: tech, name: 'Marketing', description: 'Plan launches and share updates with customers.' },
    { id: 'ws_hz_ops', orgId: creative, name: 'Client Projects', description: 'Organize design and campaign work for clients.' },
  ];

  const projects = [
    { id: 'prj_nx_1', orgId: tech, wsId: 'ws_nx_eng', name: 'Website Development', description: 'Give the company website a fresh look.' },
    { id: 'prj_nx_2', orgId: tech, wsId: 'ws_nx_eng', name: 'Mobile App Development', description: 'Build the first version of our mobile app.' },
    { id: 'prj_nx_4', orgId: tech, wsId: 'ws_nx_mkt', name: 'Product Launch', description: 'Prepare the materials for our next launch.' },
    { id: 'prj_hz_1', orgId: creative, wsId: 'ws_hz_ops', name: 'Marketing Campaign', description: 'Plan a spring campaign for a local business.' },
  ];

  const tasks = [
    { id: 'tsk_nx_1', orgId: tech, wsId: 'ws_nx_eng', projectId: 'prj_nx_1', title: 'Draft the homepage layout', assigneeId: 'usr_maya', status: 'in_progress' },
    { id: 'tsk_nx_2', orgId: tech, wsId: 'ws_nx_eng', projectId: 'prj_nx_1', title: 'Write the About page', assigneeId: 'usr_liam', status: 'todo' },
    { id: 'tsk_nx_3', orgId: tech, wsId: 'ws_nx_eng', projectId: 'prj_nx_1', title: 'Review the website brief', assigneeId: 'usr_alex', status: 'completed' },
    { id: 'tsk_nx_5', orgId: tech, wsId: 'ws_nx_eng', projectId: 'prj_nx_2', title: 'Sketch the sign-in screen', assigneeId: 'usr_priya', status: 'in_progress' },
    { id: 'tsk_nx_6', orgId: tech, wsId: 'ws_nx_eng', projectId: 'prj_nx_2', title: 'Test the onboarding screens', assigneeId: 'usr_alex', status: 'todo' },
    { id: 'tsk_nx_10', orgId: tech, wsId: 'ws_nx_mkt', projectId: 'prj_nx_4', title: 'Write the launch email', assigneeId: 'usr_liam', status: 'todo' },
    { id: 'tsk_hz_1', orgId: creative, wsId: 'ws_hz_ops', projectId: 'prj_hz_1', title: 'Draft social media posts', assigneeId: 'usr_elena', status: 'in_progress' },
    { id: 'tsk_hz_2', orgId: creative, wsId: 'ws_hz_ops', projectId: 'prj_hz_1', title: 'Review campaign artwork', assigneeId: 'usr_noah', status: 'todo' },
  ];

  const ignorePrefix = db.client === 'mysql' ? 'INSERT IGNORE' : 'INSERT';
  const conflictSuffix = db.client === 'mysql' ? '' : ' ON CONFLICT DO NOTHING';

  await db.withTransaction(async (tx) => {
    for (const org of organizations) {
      await tx.execute(
        `${ignorePrefix} INTO organizations
          (id, name, description, status, allow_member_invites, default_workspace_visibility, created_at, updated_at)
         VALUES (?, ?, ?, 'active', 1, 'public', ?, ?)${conflictSuffix}`,
        [org.id, org.name, org.description, createdAt, createdAt],
      );
    }

    for (const user of users) {
      await tx.execute(
        `${ignorePrefix} INTO users (id, name, email, password_hash, avatar_color, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)${conflictSuffix}`,
        [user.id, user.name, user.email, passwordHash, user.avatarColor, createdAt, createdAt],
      );
    }

    for (const member of memberships) {
      await tx.execute(
        `${ignorePrefix} INTO memberships (id, organization_id, user_id, role, status, joined_at)
         VALUES (?, ?, ?, ?, 'active', ?)${conflictSuffix}`,
        [member.id, member.orgId, member.userId, member.role, createdAt],
      );
    }

    for (const ws of workspaces) {
      await tx.execute(
        `${ignorePrefix} INTO workspaces (id, organization_id, name, description, admin_user_id, is_private, created_at)
         VALUES (?, ?, ?, ?, 'usr_alex', 0, ?)${conflictSuffix}`,
        [ws.id, ws.orgId, ws.name, ws.description, createdAt],
      );
      await tx.execute(
        `${ignorePrefix} INTO workspace_members (organization_id, workspace_id, user_id)
         VALUES (?, ?, 'usr_alex')${conflictSuffix}`,
        [ws.orgId, ws.id],
      );
    }

    for (const project of projects) {
      await tx.execute(
        `${ignorePrefix} INTO projects (id, organization_id, workspace_id, name, description, created_at)
         VALUES (?, ?, ?, ?, ?, ?)${conflictSuffix}`,
        [project.id, project.orgId, project.wsId, project.name, project.description, createdAt],
      );
    }

    for (const task of tasks) {
      await tx.execute(
        `${ignorePrefix} INTO tasks
          (id, organization_id, workspace_id, project_id, title, description, assignee_id, status, due_date, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '', ?, ?, '', ?, ?)${conflictSuffix}`,
        [task.id, task.orgId, task.wsId, task.projectId, task.title, task.assigneeId, task.status, createdAt, createdAt],
      );
    }
  });

  logger.info('Seeded sample organizations, users, workspaces, projects, and tasks', {
    client: db.client,
    organizations: organizations.length,
    users: users.length,
    tasks: tasks.length,
  });

  return true;
}
