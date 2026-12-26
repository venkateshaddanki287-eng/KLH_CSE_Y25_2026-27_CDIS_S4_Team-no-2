import { useState } from 'react';
import { ClipboardList, FolderKanban, Layers3, Pencil, Plus } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { EmptyState, PageHeading } from '@/components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useTenantData } from '@/hooks/useTenantData';
import { TASK_STATUS_LABELS } from '@/lib/permissions';
import { formatDate } from '@/lib/utils';
import { useAppStore } from '@/store/useAppStore';
import type { Task, TaskStatus } from '@/types';

const statuses = Object.entries(TASK_STATUS_LABELS) as [TaskStatus, string][];

export function ProjectsPage() {
  const { canManage, projects, tasks, workspaces, members } = useTenantData();
  const [search, setSearch] = useSearchParams();
  const workspaceFilter = workspaces.find((workspace) => workspace.id === search.get('workspace'));
  const visibleProjects = workspaceFilter ? projects.filter((project) => project.workspaceId === workspaceFilter.id) : projects;
  const project = visibleProjects.find((project) => project.id === search.get('project')) ?? visibleProjects[0];
  const projectTasks = project ? tasks.filter((task) => task.projectId === project.id) : [];
  const activeMembers = members.filter(({ membership }) => membership.status === 'active');
  const createProject = useAppStore((state) => state.createProject);
  const createTask = useAppStore((state) => state.createTask);
  const moveTask = useAppStore((state) => state.moveTask);
  const updateTask = useAppStore((state) => state.updateTask);
  const [newProject, setNewProject] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | 'new' | null>(null);
  const existingTask = editingTask === 'new' ? null : editingTask;

  return (
    <div className="page-stack">
      <PageHeading title="Projects & Tasks" description={canManage ? 'Organize projects, assign work, and keep tasks moving.' : 'Keep track of your assigned work and update its status.'}
        action={canManage && workspaces.length > 0 && <Button onClick={() => setNewProject(true)}><Plus size={18} /> New project</Button>} />
      {workspaceFilter && <div className="filter-banner"><Layers3 size={17} /><span>{workspaceFilter.name}</span><Link to="/projects" className="text-link">Show all projects</Link></div>}
      {project ? (
        <div className="projects-layout">
          <aside className="panel project-picker" aria-label="Projects">
            <h2>Projects</h2>
            {visibleProjects.map((item) => (
              <button key={item.id} type="button" className="project-option" aria-pressed={item.id === project.id} onClick={() => {
                const next = new URLSearchParams(search);
                next.set('project', item.id);
                setSearch(next, { replace: true });
              }}><FolderKanban size={17} /><span>{item.name}</span></button>
            ))}
          </aside>
          <section className="panel project-panel">
            <div className="panel-heading project-heading">
              <div><h2>{project.name}</h2>{project.description && <p>{project.description}</p>}</div>
              {canManage && <Button size="sm" variant="outline" onClick={() => setEditingTask('new')}><Plus size={16} /> New task</Button>}
            </div>
            {projectTasks.length ? (
              <ul className="list-rows">
                {projectTasks.map((task) => {
                  const assignee = activeMembers.find(({ user }) => user.id === task.assigneeId)?.user;
                  return (
                    <li key={task.id} className="list-row project-task">
                      <span className={`status-dot status-${task.status}`} aria-hidden />
                      <div className="row-main">
                        <strong>{task.title}</strong>
                        {task.description && <p>{task.description}</p>}
                        <span>{assignee?.name ?? 'Unassigned'}{task.dueDate && ` · Due ${formatDate(task.dueDate)}`}</span>
                      </div>
                      <div className="task-actions">
                        <Select aria-label={`Status for ${task.title}`} value={task.status} onChange={(event) => moveTask(task.id, event.target.value as TaskStatus)}>
                          {statuses.map(([status, label]) => <option key={status} value={status}>{label}</option>)}
                        </Select>
                        {canManage && <Button variant="ghost" size="icon" aria-label={`Edit ${task.title}`} onClick={() => setEditingTask(task)}><Pencil size={16} /></Button>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : <EmptyState icon={ClipboardList} title="No tasks yet" description="Add a task to start tracking work on this project." />}
          </section>
        </div>
      ) : (
        <div className="panel">
          <EmptyState icon={FolderKanban} title={canManage ? 'No projects yet' : 'No assigned tasks'}
            description={canManage ? (workspaces.length ? 'Create a project to start adding tasks.' : 'Create a workspace before starting your first project.') : 'Tasks will appear here when a teammate assigns them to you.'} />
          {canManage && workspaces.length === 0 && <div className="empty-action"><Link className="text-link" to="/workspaces">Go to workspaces</Link></div>}
        </div>
      )}
      {newProject && (
        <Modal title="New project" onClose={() => setNewProject(false)}>
          <form className="form-stack" onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const created = createProject({ name: String(data.get('name')), description: String(data.get('description')), workspaceId: String(data.get('workspace')) });
            if (created) {
              setNewProject(false);
              setSearch({ project: created.id }, { replace: true });
            }
          }}>
            <Field label="Project name"><Input name="name" required maxLength={100} /></Field>
            <Field label="Workspace"><Select name="workspace" defaultValue={workspaceFilter?.id ?? workspaces[0]?.id} required>
              {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </Select></Field>
            <Field label="Description"><Textarea name="description" rows={3} maxLength={500} /></Field>
            <div className="form-actions"><Button variant="outline" onClick={() => setNewProject(false)}>Cancel</Button><Button type="submit">Create project</Button></div>
          </form>
        </Modal>
      )}
      {editingTask && project && (
        <Modal title={existingTask ? 'Edit task' : 'New task'} onClose={() => setEditingTask(null)}>
          <form className="form-stack" onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const details = { title: String(data.get('title')), description: String(data.get('description')), assigneeId: String(data.get('assignee')), dueDate: String(data.get('due')) };
            if (existingTask ? updateTask(existingTask.id, details) : createTask(project.id, details)) setEditingTask(null);
          }}>
            <Field label="Task name"><Input name="title" defaultValue={existingTask?.title} required maxLength={150} /></Field>
            <Field label="Description"><Textarea name="description" defaultValue={existingTask?.description} rows={3} maxLength={500} /></Field>
            <div className="form-grid">
              <Field label="Assignee"><Select name="assignee" defaultValue={existingTask?.assigneeId ?? ''}>
                <option value="">Unassigned</option>
                {activeMembers.map(({ user }) => <option value={user.id} key={user.id}>{user.name}</option>)}
              </Select></Field>
              <Field label="Due date"><Input type="date" name="due" defaultValue={existingTask?.dueDate.slice(0, 10)} /></Field>
            </div>
            <div className="form-actions"><Button variant="outline" onClick={() => setEditingTask(null)}>Cancel</Button><Button type="submit">{existingTask ? 'Save task' : 'Create task'}</Button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
