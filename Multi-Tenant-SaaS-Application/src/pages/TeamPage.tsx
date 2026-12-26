import { useState } from 'react';
import { UserMinus, UserPlus, Users } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState, PageHeading } from '@/components/ui/EmptyState';
import { Field, Input, Select } from '@/components/ui/Input';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { useTenantData } from '@/hooks/useTenantData';
import { ROLE_LABELS } from '@/lib/permissions';
import { useAppStore } from '@/store/useAppStore';
import type { Role } from '@/types';

export function TeamPage() {
  const { activeOrg, currentUser, isAdmin, members } = useTenantData();
  const inviteMember = useAppStore((state) => state.inviteMember);
  const updateMembership = useAppStore((state) => state.updateMembership);
  const removeMember = useAppStore((state) => state.removeMember);
  const [invite, setInvite] = useState(false);
  const [removing, setRemoving] = useState<(typeof members)[number] | null>(null);
  const canInvite = isAdmin && activeOrg?.settings.allowMemberInvites;

  return (
    <div className="page-stack">
      <PageHeading title="Team Members" description="See who belongs to this organization and what they can manage."
        action={canInvite && <Button onClick={() => setInvite(true)}><UserPlus size={18} /> Invite member</Button>} />
      <section className="panel">
        <div className="panel-heading"><h2>{activeOrg?.name}</h2>{isAdmin && !canInvite && <span className="muted">Invitations are turned off</span>}</div>
        {members.length ? (
          <ul className="list-rows">
            {members.map(({ membership, user }) => {
              const self = currentUser?.id === user.id;
              const invited = membership.status === 'invited';
              return (
                <li key={membership.id} className="list-row member-row">
                  <Avatar name={user.name} color={user.avatarColor} size="lg" />
                  <div className="row-main"><strong>{user.name}{self && ' (you)'}</strong><span>{user.email}{invited && ' · Invited'}</span></div>
                  <div className="task-actions">
                    {isAdmin && !self ? <>
                      <Select aria-label={`Role for ${user.name}`} value={membership.role} onChange={(event) => updateMembership(membership.id, event.target.value as Role)}>
                        {Object.entries(ROLE_LABELS).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
                      </Select>
                      <Button variant="ghost" size="icon" onClick={() => setRemoving({ membership, user })} aria-label={invited ? `Cancel invitation for ${user.name}` : `Remove ${user.name}`}><UserMinus size={17} /></Button>
                    </> : <span className="role-label">{ROLE_LABELS[membership.role]}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={Users} title="No team members yet" description="Your team will appear here." />}
      </section>
      {invite && (
        <Modal title="Invite member" onClose={() => setInvite(false)}>
          <form className="form-stack" onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            if (inviteMember({ name: String(data.get('name')), email: String(data.get('email')) }, data.get('role') as Role)) setInvite(false);
          }}>
            <p className="muted">The invitee can sign in with this email in the same browser and accept the invitation. CloudSpace does not send email.</p>
            <Field label="Full name"><Input name="name" required maxLength={100} /></Field>
            <Field label="Email"><Input name="email" type="email" required maxLength={254} /></Field>
            <Field label="Role"><Select name="role" defaultValue="member">
              {Object.entries(ROLE_LABELS).map(([role, name]) => <option key={role} value={role}>{name}</option>)}
            </Select></Field>
            <div className="form-actions"><Button variant="outline" onClick={() => setInvite(false)}>Cancel</Button><Button type="submit">Create invitation</Button></div>
          </form>
        </Modal>
      )}
      {removing && (
        <ConfirmDialog title={removing.membership.status === 'invited' ? 'Cancel invitation?' : 'Remove member?'}
          description={`${removing.user.name} will lose access to ${activeOrg?.name}. Any assigned tasks will become unassigned.`}
          confirmLabel={removing.membership.status === 'invited' ? 'Cancel invitation' : 'Remove member'}
          onClose={() => setRemoving(null)} onConfirm={() => removeMember(removing.membership.id)} />
      )}
    </div>
  );
}
