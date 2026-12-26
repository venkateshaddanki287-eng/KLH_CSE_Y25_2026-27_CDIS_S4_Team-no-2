import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { createMysqlDatabase } from '../src/db/mysql.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedDatabase } from '../src/db/seed.js';
import type { SqlDatabase } from '../src/db/types.js';

let db: SqlDatabase;
let server: http.Server;
let baseUrl: string;

async function api<T = Record<string, unknown>>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

before(async () => {
  db = createMysqlDatabase(config.mysql);
  const ok = await db.ping();
  assert.equal(ok, true, 'MySQL must be running and reachable for integration tests');

  await runMigrations(db);
  await seedDatabase(db, config.demoUserPassword, { force: true });

  const app = createApp(db);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (db) await db.close();
});

test('health and readiness endpoints report connected MySQL database', async () => {
  const health = await api<{ status: string; dbClient: string; database: string }>('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  assert.equal(health.data.dbClient, 'mysql');
  assert.equal(health.data.database, 'connected');

  const ready = await api<{ ready: boolean }>('/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.data.ready, true);
});

test('unauthenticated requests are rejected with 401', async () => {
  const res = await api('/bootstrap');
  assert.equal(res.status, 401);
});

test('verified email+password login works and rejects invalid password', async () => {
  const bad = await api('/auth/login', {
    method: 'POST',
    body: { email: 'alex@nexustech.io', password: 'WrongPassword123!' },
  });
  assert.equal(bad.status, 401);

  const ok = await api<{ token: string; session: { currentUserId: string; activeOrganizationId: string } }>(
    '/auth/login',
    {
      method: 'POST',
      body: { email: 'alex@nexustech.io', password: config.demoUserPassword },
    },
  );
  assert.equal(ok.status, 200);
  assert.equal(ok.data.session.currentUserId, 'usr_alex');
  assert.ok(ok.data.token.length > 20);
  await api('/auth/logout', { method: 'POST', token: ok.data.token });
});

test('full multi-tenant lifecycle, RBAC, invitations, cascade deletes, audit logs, and cross-tenant isolation', async () => {
  const unique = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const emailA = `owner_a_${unique}@example.test`;
  const emailB = `owner_b_${unique}@example.test`;
  const inviteeEmail = `invitee_${unique}@example.test`;

  // 1. Register Org A and Org B with real passwords.
  const regA = await api<{ token: string; session: { activeOrganizationId: string; currentUserId: string } }>(
    '/auth/register',
    {
      method: 'POST',
      body: { name: 'Alice A', email: emailA, password: 'StrongPassword!1', organizationName: 'Alpha Corp' },
    },
  );
  assert.equal(regA.status, 201);
  const tokenA = regA.data.token;
  const orgA = regA.data.session.activeOrganizationId;

  const regB = await api<{ token: string; session: { activeOrganizationId: string; currentUserId: string } }>(
    '/auth/register',
    {
      method: 'POST',
      body: { name: 'Bob B', email: emailB, password: 'StrongPassword!2', organizationName: 'Beta Corp' },
    },
  );
  assert.equal(regB.status, 201);
  const tokenB = regB.data.token;
  const orgB = regB.data.session.activeOrganizationId;

  // 2. Cross-tenant access must be blocked.
  const crossRead = await api(`/organizations/${orgA}/workspaces`, { token: tokenB });
  assert.equal(crossRead.status, 403);

  const crossSwitch = await api('/auth/switch-organization', {
    method: 'POST',
    token: tokenB,
    body: { organizationId: orgA },
  });
  assert.equal(crossSwitch.status, 403);

  // 3. Create workspace, project, and task in Org A.
  const wsRes = await api<{ workspace: { id: string } }>(`/organizations/${orgA}/workspaces`, {
    method: 'POST',
    token: tokenA,
    body: { name: 'Engineering', description: 'Core eng team', isPrivate: false },
  });
  assert.equal(wsRes.status, 201);
  const wsId = wsRes.data.workspace.id;

  const prjRes = await api<{ project: { id: string } }>(`/organizations/${orgA}/projects`, {
    method: 'POST',
    token: tokenA,
    body: { workspaceId: wsId, name: 'API Platform', description: 'REST API' },
  });
  assert.equal(prjRes.status, 201);
  const prjId = prjRes.data.project.id;

  // Cross-tenant project referencing Org A workspace from Org B must fail.
  const crossProject = await api(`/organizations/${orgB}/projects`, {
    method: 'POST',
    token: tokenB,
    body: { workspaceId: wsId, name: 'Hijack', description: '' },
  });
  assert.equal(crossProject.status, 400);

  // 4. Invite a member to Org A, sign in as invitee, accept invitation, verify member RBAC.
  const inviteRes = await api<{ membership: { id: string; status: string }; user: { id: string } }>(
    `/organizations/${orgA}/members/invite`,
    {
      method: 'POST',
      token: tokenA,
      body: { name: 'Carol Member', email: inviteeEmail, role: 'member' },
    },
  );
  assert.equal(inviteRes.status, 201);
  assert.equal(inviteRes.data.membership.status, 'invited');
  const inviteeId = inviteRes.data.user.id;
  const inviteeMembershipId = inviteRes.data.membership.id;

  const inviteeLogin = await api<{ token: string }>('/auth/demo-login', {
    method: 'POST',
    body: { email: inviteeEmail },
  });
  assert.equal(inviteeLogin.status, 200);
  const tokenInvitee = inviteeLogin.data.token;

  const joinRes = await api<{ session: { activeOrganizationId: string } }>(`/organizations/${orgA}/join`, {
    method: 'POST',
    token: tokenInvitee,
  });
  assert.equal(joinRes.status, 200);
  assert.equal(joinRes.data.session.activeOrganizationId, orgA);

  // Assign task to Carol and another task to Alice.
  const taskCarol = await api<{ task: { id: string } }>(`/organizations/${orgA}/tasks`, {
    method: 'POST',
    token: tokenA,
    body: { projectId: prjId, title: 'Carol Task', description: '', assigneeId: inviteeId, dueDate: '' },
  });
  assert.equal(taskCarol.status, 201);

  const taskAlice = await api<{ task: { id: string } }>(`/organizations/${orgA}/tasks`, {
    method: 'POST',
    token: tokenA,
    body: {
      projectId: prjId,
      title: 'Alice Task',
      description: '',
      assigneeId: regA.data.session.currentUserId,
      dueDate: '',
    },
  });
  assert.equal(taskAlice.status, 201);

  // Member sees only their own task, can move their own task, cannot move Alice's, cannot create workspace, cannot view audit logs.
  const memberTasks = await api<{ tasks: { id: string }[] }>(`/organizations/${orgA}/tasks`, {
    token: tokenInvitee,
  });
  assert.deepEqual(
    memberTasks.data.tasks.map((t) => t.id),
    [taskCarol.data.task.id],
  );

  const moveOwn = await api<{ task: { status: string } }>(
    `/organizations/${orgA}/tasks/${taskCarol.data.task.id}/status`,
    { method: 'PATCH', token: tokenInvitee, body: { status: 'completed' } },
  );
  assert.equal(moveOwn.status, 200);
  assert.equal(moveOwn.data.task.status, 'completed');

  const moveOther = await api(`/organizations/${orgA}/tasks/${taskAlice.data.task.id}/status`, {
    method: 'PATCH',
    token: tokenInvitee,
    body: { status: 'completed' },
  });
  assert.equal(moveOther.status, 403);

  const memberCreateWs = await api(`/organizations/${orgA}/workspaces`, {
    method: 'POST',
    token: tokenInvitee,
    body: { name: 'Forbidden WS', description: '', isPrivate: false },
  });
  assert.equal(memberCreateWs.status, 403);

  const memberAudit = await api(`/organizations/${orgA}/audit-logs`, { token: tokenInvitee });
  assert.equal(memberAudit.status, 403);

  // 5. Removing Carol unassigns her task cleanly.
  const removeRes = await api(`/organizations/${orgA}/members/${inviteeMembershipId}`, {
    method: 'DELETE',
    token: tokenA,
  });
  assert.equal(removeRes.status, 200);

  const fetchedTask = await api<{ task: { assigneeId: string } }>(
    `/organizations/${orgA}/tasks/${taskCarol.data.task.id}`,
    { token: tokenA },
  );
  assert.equal(fetchedTask.data.task.assigneeId, '');

  // 6. Deleting workspace cascades projects and tasks cleanly.
  const delWs = await api(`/organizations/${orgA}/workspaces/${wsId}`, {
    method: 'DELETE',
    token: tokenA,
  });
  assert.equal(delWs.status, 200);

  const remainingProjects = await api<{ projects: unknown[] }>(`/organizations/${orgA}/projects`, {
    token: tokenA,
  });
  assert.equal(remainingProjects.data.projects.length, 0);

  const remainingTasks = await api<{ tasks: unknown[] }>(`/organizations/${orgA}/tasks`, {
    token: tokenA,
  });
  assert.equal(remainingTasks.data.tasks.length, 0);

  // 7. Tenant-isolated document storage metadata & cross-tenant isolation.
  const docCreate = await api<{ document: { id: string; objectKey: string } }>(
    `/organizations/${orgA}/documents`,
    {
      method: 'POST',
      token: tokenA,
      body: {
        fileName: 'architecture-spec.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      },
    },
  );
  assert.equal(docCreate.status, 201);
  assert.ok(docCreate.data.document.objectKey.startsWith(`orgs/${orgA}/docs/`));

  const crossDocRead = await api(`/organizations/${orgA}/documents`, { token: tokenB });
  assert.equal(crossDocRead.status, 403);

  const docDel = await api(`/organizations/${orgA}/documents/${docCreate.data.document.id}`, {
    method: 'DELETE',
    token: tokenA,
  });
  assert.equal(docDel.status, 200);

  // 8. CloudWatch-compatible aggregate metrics & admin-only tenant activity metrics.
  const aggMetrics = await api<{ instanceId: string; totalRequests: number; latency: { avgMs: number } }>(
    '/metrics',
  );
  assert.equal(aggMetrics.status, 200);
  assert.ok(aggMetrics.data.totalRequests > 0);
  assert.ok(aggMetrics.data.instanceId.length > 0);

  const tenantMetrics = await api<{ activity: { requests: number; mutations: number } }>(
    `/organizations/${orgA}/metrics`,
    { token: tokenA },
  );
  assert.equal(tenantMetrics.status, 200);
  assert.ok(tenantMetrics.data.activity.requests > 0);

  // 9. Admin audit logs record the lifecycle.
  const logs = await api<{ auditLogs: { actionType: string }[] }>(`/organizations/${orgA}/audit-logs`, {
    token: tokenA,
  });
  assert.equal(logs.status, 200);
  const actions = new Set(logs.data.auditLogs.map((l) => l.actionType));
  assert.ok(actions.has('org.created'));
  assert.ok(actions.has('workspace.created'));
  assert.ok(actions.has('project.created'));
  assert.ok(actions.has('task.created'));
  assert.ok(actions.has('member.invited'));
  assert.ok(actions.has('member.joined'));
  assert.ok(actions.has('member.removed'));
  assert.ok(actions.has('workspace.deleted'));
  assert.ok(actions.has('document.created'));
  assert.ok(actions.has('document.deleted'));

  // Clean up test organizations and users from MySQL.
  await db.execute('DELETE FROM organizations WHERE id IN (?, ?)', [orgA, orgB]);
  await db.execute('DELETE FROM users WHERE LOWER(email) IN (?, ?, ?)', [emailA, emailB, inviteeEmail]);
});
