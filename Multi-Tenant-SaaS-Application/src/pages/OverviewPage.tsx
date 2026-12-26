import { ArrowRight, CheckCircle2, Layers3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@/components/ui/EmptyState';
import { useTenantData } from '@/hooks/useTenantData';
import { TASK_STATUS_LABELS } from '@/lib/permissions';

export function OverviewPage() {
  const { members, workspaces, projects, tasks, canManage } = useTenantData();
  const pending = tasks.filter((task) => task.status !== 'completed');
  const metrics = [
    { label: 'Total members', value: members.filter(({ membership }) => membership.status === 'active').length, to: '/team' },
    { label: 'Workspaces', value: workspaces.length, to: '/workspaces' },
    { label: 'Projects', value: projects.length, to: '/projects' },
    { label: canManage ? 'Pending tasks' : 'Your pending tasks', value: pending.length, to: '/projects' },
  ];

  return (
    <div className="page-stack">
      <div className="page-heading"><h1>Dashboard</h1></div>
      <section className="panel metrics" aria-label="Dashboard totals">
        {metrics.map(({ label, to, value }) => (
          <Link className="metric" to={to} key={label}>
            <strong>{value}</strong>
            <span className="metric-label">{label}</span>
          </Link>
        ))}
      </section>
      <div className="dashboard-panels">
        <section className="panel">
          <div className="panel-heading"><h2>Workspaces</h2><Link className="text-link" to="/workspaces">View all <ArrowRight size={15} /></Link></div>
          {workspaces.length ? (
            <ul className="list-rows">
              {workspaces.slice(0, 3).map((workspace) => (
                <li key={workspace.id} className="list-row">
                  <Layers3 size={17} className="muted" aria-hidden />
                  <div className="row-main"><strong>{workspace.name}</strong><span>{workspace.description || (workspace.isPrivate ? 'Private workspace' : 'Shared workspace')}</span></div>
                </li>
              ))}
            </ul>
          ) : <EmptyState icon={Layers3} title="No workspaces yet" description="Workspaces will appear here when they’re created." />}
        </section>
        <section className="panel">
          <div className="panel-heading"><h2>{canManage ? 'Pending tasks' : 'Your pending tasks'}</h2><Link className="text-link" to="/projects">View tasks <ArrowRight size={15} /></Link></div>
          {pending.length ? (
            <ul className="list-rows">
              {pending.slice(0, 4).map((task) => (
                <li key={task.id}>
                  <Link className="list-row task-link" to={`/projects?project=${encodeURIComponent(task.projectId)}`}>
                    <span className={`status-dot status-${task.status}`} aria-label={TASK_STATUS_LABELS[task.status]} />
                    <div className="row-main"><strong>{task.title}</strong><span>{projects.find((project) => project.id === task.projectId)?.name ?? 'Project'}</span></div>
                    <ArrowRight size={15} className="row-arrow" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <EmptyState icon={CheckCircle2} title="All caught up" description="There are no pending tasks in your view." />}
        </section>
      </div>
    </div>
  );
}
