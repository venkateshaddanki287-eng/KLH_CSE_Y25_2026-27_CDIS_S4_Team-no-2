import { useState } from 'react';
import { ArrowRight, Layers3, LockKeyhole, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { EmptyState, PageHeading } from '@/components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '@/components/ui/Input';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { useTenantData } from '@/hooks/useTenantData';
import { useAppStore } from '@/store/useAppStore';
import type { Workspace } from '@/types';

export function WorkspacesPage() {
  const { activeOrg, canManage, workspaces, projects } = useTenantData();
  const createWorkspace = useAppStore((state) => state.createWorkspace);
  const updateWorkspace = useAppStore((state) => state.updateWorkspace);
  const deleteWorkspace = useAppStore((state) => state.deleteWorkspace);
  const [editing, setEditing] = useState<Workspace | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Workspace | null>(null);
  const existing = editing === 'new' ? null : editing;

  return (
    <div className="page-stack">
      <PageHeading title="Workspaces" description="Give each team or area of work a place to organize its projects."
        action={canManage && <Button onClick={() => setEditing('new')}><Plus size={18} /> New workspace</Button>} />
      {workspaces.length ? (
        <div className="workspace-grid">
          {workspaces.map((workspace) => {
            const count = projects.filter((project) => project.workspaceId === workspace.id).length;
            return (
              <article key={workspace.id} className="workspace-card panel">
                <div className="workspace-card-top">
                  <span className="tile tile-blue"><Layers3 size={21} /></span>
                  {canManage && <div className="inline-actions">
                    <Button variant="ghost" size="icon" aria-label={`Edit ${workspace.name}`} onClick={() => setEditing(workspace)}><Pencil size={16} /></Button>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${workspace.name}`} onClick={() => setDeleting(workspace)}><Trash2 size={16} /></Button>
                  </div>}
                </div>
                <h2>{workspace.name}</h2>
                <p>{workspace.description || 'No description yet.'}</p>
                <div className="workspace-card-footer">
                  <span>{workspace.isPrivate && <LockKeyhole size={14} />}{count} {count === 1 ? 'project' : 'projects'}</span>
                  <Link className="text-link" to={`/projects?workspace=${encodeURIComponent(workspace.id)}`}>View projects <ArrowRight size={15} /></Link>
                </div>
              </article>
            );
          })}
        </div>
      ) : <div className="panel"><EmptyState icon={Layers3} title="No workspaces yet" description={canManage ? 'Create a workspace to start organizing projects.' : 'Your workspaces will appear here.'} /></div>}

      {editing && (
        <Modal title={existing ? 'Edit workspace' : 'New workspace'} onClose={() => setEditing(null)}>
          <form className="form-stack" onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const details = { name: String(data.get('name')), description: String(data.get('description')), isPrivate: data.get('visibility') === 'private' };
            const saved = existing ? updateWorkspace(existing.id, details) : createWorkspace(details);
            if (saved) setEditing(null);
          }}>
            <Field label="Workspace name"><Input name="name" defaultValue={existing?.name} required maxLength={100} /></Field>
            <Field label="Description"><Textarea name="description" defaultValue={existing?.description} maxLength={500} rows={3} /></Field>
            <Field label="Visibility"><Select name="visibility" defaultValue={existing ? (existing.isPrivate ? 'private' : 'public') : activeOrg?.settings.defaultWorkspaceVisibility}>
              <option value="public">Shared with the organization</option>
              <option value="private">Private workspace</option>
            </Select></Field>
            <div className="form-actions"><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit">{existing ? 'Save workspace' : 'Create workspace'}</Button></div>
          </form>
        </Modal>
      )}
      {deleting && <ConfirmDialog title="Delete workspace?" description={`“${deleting.name}” and its projects and tasks will be permanently deleted from this organization.`}
        confirmLabel="Delete workspace" onClose={() => setDeleting(null)} onConfirm={() => deleteWorkspace(deleting.id)} />}
    </div>
  );
}
