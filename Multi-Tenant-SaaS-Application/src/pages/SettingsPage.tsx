import { useEffect } from 'react';
import { Building2, Info, Moon, ShieldCheck, UserRound } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { PageHeading } from '@/components/ui/EmptyState';
import { Field, Input, Select, Textarea } from '@/components/ui/Input';
import { useTenantData } from '@/hooks/useTenantData';
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/permissions';
import { useAppStore } from '@/store/useAppStore';
import type { Role } from '@/types';

export function SettingsPage() {
  const { activeOrg, currentUser, isAdmin } = useTenantData();
  const { hash } = useLocation();
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const updateOrganization = useAppStore((state) => state.updateOrganization);
  const updateCurrentUser = useAppStore((state) => state.updateCurrentUser);

  useEffect(() => {
    if (hash === '#demo') document.getElementById('demo')?.scrollIntoView();
  }, [hash]);

  if (!activeOrg || !currentUser) return null;
  return (
    <div className="page-stack">
      <PageHeading title="Settings" description="Manage your organization, account, and appearance." />
      <div className="settings-grid">
        <section className="panel">
          <div className="panel-heading"><h2><Building2 size={18} /> Organization</h2></div>
          <form className="panel-body form-stack" onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            updateOrganization({ name: String(data.get('name')), description: String(data.get('description')) },
              { ...activeOrg.settings, allowMemberInvites: data.has('allowInvites') });
          }}>
            <Field label="Organization name"><Input name="name" defaultValue={activeOrg.name} readOnly={!isAdmin} required maxLength={100} /></Field>
            <Field label="Description"><Textarea name="description" defaultValue={activeOrg.description} readOnly={!isAdmin} maxLength={500} rows={3} /></Field>
            {isAdmin && <>
              <label className="checkbox-field"><input type="checkbox" name="allowInvites" defaultChecked={activeOrg.settings.allowMemberInvites} /> Allow admins to invite members</label>
              <div><Button type="submit">Save organization</Button></div>
            </>}
          </form>
        </section>
        <section className="panel">
          <div className="panel-heading"><h2><UserRound size={18} /> Account</h2></div>
          <form className="panel-body form-stack" onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            updateCurrentUser({ name: String(data.get('name')), email: String(data.get('email')) });
          }}>
            <Field label="Full name"><Input name="name" defaultValue={currentUser.name} required maxLength={100} /></Field>
            <Field label="Email"><Input name="email" type="email" defaultValue={currentUser.email} required maxLength={254} /></Field>
            <div><Button type="submit">Save account</Button></div>
            <div className="settings-appearance">
              <Moon size={18} /><Field label="Appearance"><Select value={theme} onChange={(event) => setTheme(event.target.value === 'dark' ? 'dark' : 'light')}>
                <option value="light">Light</option><option value="dark">Dark</option>
              </Select></Field>
            </div>
          </form>
        </section>
        <section className="panel">
          <div className="panel-heading"><h2><ShieldCheck size={18} /> Role permissions</h2></div>
          <ul className="list-rows">
            {(Object.keys(ROLE_LABELS) as Role[]).map((role) => (
              <li key={role} className="list-row"><div className="row-main"><strong>{ROLE_LABELS[role]}</strong><span>{ROLE_DESCRIPTIONS[role]}</span></div></li>
            ))}
          </ul>
        </section>
        <section className="panel" id="demo">
          <div className="panel-heading"><h2><Info size={18} /> About this demo</h2></div>
          <div className="panel-body demo-copy">
            <p>CloudSpace simulates sign-in, invitations, and role permissions. It stores all data in this browser and filters the interface by your active organization.</p>
            <p>A production deployment needs verified authentication and tenant access checks in its API and database. Anyone with access to this browser can inspect its local data.</p>
          </div>
        </section>
      </div>
    </div>
  );
}
