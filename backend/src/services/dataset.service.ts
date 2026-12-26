import type { SqlDatabase } from '../db/types.js';
import { canManageWork, isAdminRole } from '../lib/permissions.js';
import { auditRepo } from '../repositories/audit.repo.js';
import { membershipsRepo } from '../repositories/memberships.repo.js';
import { orgsRepo } from '../repositories/orgs.repo.js';
import { projectsRepo } from '../repositories/projects.repo.js';
import { tasksRepo } from '../repositories/tasks.repo.js';
import { usersRepo } from '../repositories/users.repo.js';
import { workspacesRepo } from '../repositories/workspaces.repo.js';
import type {
  AuthBootstrapPayload,
  AuditLog,
  Membership,
  Project,
  Task,
  Workspace,
} from '../types/domain.js';

/**
 * Builds a strictly user- and active-organization-scoped snapshot matching
 * the frontend's CloudSpaceDataset shape. No data from unrelated tenants is ever returned.
 */
export const datasetService = {
  async buildBootstrap(
    db: SqlDatabase,
    userId: string,
    requestedOrgId: string | null,
  ): Promise<AuthBootstrapPayload> {
    return db.withTransaction(
      async (tx) => {
        const currentUser = await usersRepo.findById(tx, userId);
        if (!currentUser) {
          return {
            session: { isAuthenticated: false, currentUserId: null, activeOrganizationId: null },
            dataset: {
              organizations: [],
              users: [],
              memberships: [],
              workspaces: [],
              projects: [],
              tasks: [],
              auditLogs: [],
            },
          };
        }

        const organizations = await orgsRepo.findForUser(tx, userId, ['active', 'invited']);
        const ownMemberships = await membershipsRepo.findForUser(tx, userId, ['active', 'invited']);

        const activeMembership = requestedOrgId
          ? ownMemberships.find(
              (m) => m.organizationId === requestedOrgId && m.status === 'active',
            )
          : undefined;
        const activeOrgId = activeMembership?.organizationId ?? null;

        let memberships: Membership[] = [...ownMemberships];
        let workspaces: Workspace[] = [];
        let projects: Project[] = [];
        let tasks: Task[] = [];
        let auditLogs: AuditLog[] = [];

        if (activeMembership && activeOrgId) {
          const isAdmin = isAdminRole(activeMembership.role);
          const canManage = canManageWork(activeMembership.role);

          const orgMemberships = await membershipsRepo.listByOrg(tx, activeOrgId, isAdmin);
          const seenMembershipIds = new Set(memberships.map((m) => m.id));
          for (const member of orgMemberships) {
            if (!seenMembershipIds.has(member.id)) {
              memberships.push(member);
              seenMembershipIds.add(member.id);
            }
          }

          const allWorkspaces = await workspacesRepo.listByOrg(tx, activeOrgId);
          workspaces = canManage
            ? allWorkspaces
            : allWorkspaces.filter((ws) => !ws.isPrivate || ws.memberIds.includes(userId));

          const allTasks = await tasksRepo.listByOrg(tx, activeOrgId);
          tasks = canManage ? allTasks : allTasks.filter((task) => task.assigneeId === userId);

          const allProjects = await projectsRepo.listByOrg(tx, activeOrgId);
          if (canManage) {
            projects = allProjects;
          } else {
            const visibleProjectIds = new Set(tasks.map((task) => task.projectId));
            projects = allProjects.filter((project) => visibleProjectIds.has(project.id));
          }

          if (isAdmin) {
            auditLogs = await auditRepo.listByOrg(tx, activeOrgId, { limit: 100 });
          }
        }

        const userIds = new Set<string>([currentUser.id]);
        for (const membership of memberships) {
          userIds.add(membership.userId);
        }
        const users = await usersRepo.findByIds(tx, [...userIds]);

        return {
          session: {
            isAuthenticated: true,
            currentUserId: currentUser.id,
            activeOrganizationId: activeOrgId,
          },
          dataset: {
            organizations,
            users,
            memberships,
            workspaces,
            projects,
            tasks,
            auditLogs,
          },
        };
      },
      { organizationId: requestedOrgId ?? '', userId },
    );
  },
};
