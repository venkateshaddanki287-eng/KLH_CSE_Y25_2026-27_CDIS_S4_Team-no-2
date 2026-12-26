import { useMemo } from 'react';
import { getOrganizationMembership, useAppStore } from '@/store/useAppStore';
import { canManageWork } from '@/lib/permissions';

export function useTenantData() {
  const dataset = useAppStore((state) => state.dataset);
  const currentUserId = useAppStore((state) => state.currentUserId);
  const activeOrganizationId = useAppStore((state) => state.activeOrganizationId);
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);

  return useMemo(() => {
    const currentUser = isAuthenticated ? dataset.users.find((user) => user.id === currentUserId) : undefined;
    const currentMembership = getOrganizationMembership(dataset, currentUser?.id ?? null, activeOrganizationId);
    const activeOrg = dataset.organizations.find((org) => org.id === currentMembership?.organizationId);
    const orgId = activeOrg?.id;
    const isAdmin = currentMembership?.role === 'admin';
    const canManage = canManageWork(currentMembership?.role);
    const availableOrganizations = currentUser ? dataset.organizations.filter((org) =>
      getOrganizationMembership(dataset, currentUser.id, org.id),
    ) : [];
    const invitations = currentUser ? dataset.organizations.filter((org) => org.status === 'active' &&
      dataset.memberships.some((member) => member.organizationId === org.id && member.userId === currentUser.id && member.status === 'invited'),
    ) : [];
    const members = dataset.memberships
      .filter((member) => member.organizationId === orgId && (member.status === 'active' || (isAdmin && member.status === 'invited')))
      .flatMap((membership) => {
        const user = dataset.users.find((entry) => entry.id === membership.userId);
        return user ? [{ membership, user }] : [];
      });
    const workspaces = dataset.workspaces.filter((workspace) => workspace.organizationId === orgId &&
      (canManage || !workspace.isPrivate || workspace.memberIds.includes(currentUser?.id ?? '')));
    const tasks = dataset.tasks.filter((task) => task.organizationId === orgId && (canManage || task.assigneeId === currentUser?.id));
    const projects = dataset.projects.filter((project) => project.organizationId === orgId &&
      (canManage || tasks.some((task) => task.projectId === project.id)));
    return {
      activeOrg, currentUser, currentMembership, availableOrganizations, invitations, members, workspaces, projects, tasks,
      isAdmin, canManage,
    };
  }, [dataset, isAuthenticated, currentUserId, activeOrganizationId]);
}
