import { useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Building2, Plus } from 'lucide-react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Field, Input, Textarea } from '@/components/ui/Input';
import { useTenantData } from '@/hooks/useTenantData';
import { Brand } from '@/layouts/AppShell';
import { useAppStore } from '@/store/useAppStore';

function AuthShell({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <Brand to="/login" />
        <header><h1>{title}</h1><p>{description}</p></header>
        {children}
      </section>
    </main>
  );
}

export function LoginPage() {
  const { activeOrg, currentUser } = useTenantData();
  const login = useAppStore((state) => state.login);
  const tryDemo = useAppStore((state) => state.tryDemo);
  if (currentUser) return <Navigate to={activeOrg ? '/' : '/select-organization'} replace />;
  return (
    <AuthShell title="Sign in to CloudSpace" description="Enter your demo account email, or explore with sample data.">
      <form className="form-stack" onSubmit={(event) => {
        event.preventDefault();
        login(String(new FormData(event.currentTarget).get('email')));
      }}>
        <Field label="Email address"><Input type="email" name="email" placeholder="you@example.com" autoComplete="email" required /></Field>
        <Button type="submit">Sign in <ArrowRight size={17} /></Button>
        <Button variant="outline" onClick={tryDemo}>Try the demo</Button>
      </form>
      <p className="auth-links">New to CloudSpace? <Link to="/signup">Create an account</Link></p>
      <p className="demo-note">Demo only. Sign-in is simulated and data stays in this browser. <Link className="text-link" to="/forgot-password">Demo recovery</Link></p>
    </AuthShell>
  );
}

export function SignupPage() {
  const { activeOrg, currentUser } = useTenantData();
  const signup = useAppStore((state) => state.signup);
  if (currentUser) return <Navigate to={activeOrg ? '/' : '/select-organization'} replace />;
  return (
    <AuthShell title="Create your account" description="Set up an organization for your team.">
      <form className="form-stack" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        signup({ name: String(data.get('name')), email: String(data.get('email')) }, String(data.get('organization')));
      }}>
        <Field label="Full name"><Input name="name" autoComplete="name" required maxLength={100} /></Field>
        <Field label="Email address"><Input type="email" name="email" autoComplete="email" required maxLength={254} /></Field>
        <Field label="Organization name"><Input name="organization" autoComplete="organization" required maxLength={100} /></Field>
        <Button type="submit">Create account <ArrowRight size={17} /></Button>
      </form>
      <p className="auth-links">Already invited or registered? <Link to="/login">Sign in</Link></p>
      <p className="demo-note">Demo accounts are saved in this browser and use simulated sign-in.</p>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  return (
    <AuthShell title="Account recovery" description="Preview the recovery request using your demo account email.">
      {email ? <p className="demo-note">Recovery was simulated for {email}. You can sign in directly with your email in this demo.</p> :
        <form className="form-stack" onSubmit={(event) => {
          event.preventDefault();
          setEmail(String(new FormData(event.currentTarget).get('email')));
        }}>
          <Field label="Email address"><Input type="email" name="email" autoComplete="email" required /></Field>
          <Button type="submit">Simulate recovery</Button>
        </form>}
      <Link className="text-link auth-links" to="/login"><ArrowLeft size={16} /> Back to sign in</Link>
    </AuthShell>
  );
}

export function OrganizationSelectionPage() {
  const { activeOrg, availableOrganizations, invitations } = useTenantData();
  const switchOrganization = useAppStore((state) => state.switchOrganization);
  const logout = useAppStore((state) => state.logout);
  const navigate = useNavigate();
  return (
    <AuthShell title="Your organizations" description="Choose where you want to work, or set up a new organization.">
      <div className="form-stack">
        {availableOrganizations.map((organization) => (
          <button key={organization.id} className="organization-option" onClick={() => {
            if (switchOrganization(organization.id)) navigate('/');
          }}>
            <span className="tile"><Building2 size={19} /></span><strong>{organization.name}</strong><ArrowRight size={17} />
          </button>
        ))}
        {invitations.length > 0 && <Link className="button button-outline button-md" to="/join-organization">View invitations ({invitations.length})</Link>}
        <Link className="button button-primary button-md" to="/create-organization"><Plus size={17} /> Create organization</Link>
      </div>
      <div className="auth-links auth-footer">
        {activeOrg && <Link to="/">Back to dashboard</Link>}
        <Button variant="ghost" size="sm" onClick={logout}>Sign out</Button>
      </div>
    </AuthShell>
  );
}

export function CreateOrganizationPage() {
  const createOrganization = useAppStore((state) => state.createOrganization);
  const navigate = useNavigate();
  return (
    <AuthShell title="Create an organization" description="Your team will start with a General workspace.">
      <form className="form-stack" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        if (createOrganization({ name: String(data.get('name')), description: String(data.get('description')) })) navigate('/');
      }}>
        <Field label="Organization name"><Input name="name" required maxLength={100} /></Field>
        <Field label="Description"><Textarea name="description" rows={3} maxLength={500} /></Field>
        <Button type="submit">Create organization <ArrowRight size={17} /></Button>
      </form>
      <Link className="text-link auth-links" to="/select-organization"><ArrowLeft size={16} /> Back to organizations</Link>
    </AuthShell>
  );
}

export function JoinOrganizationPage() {
  const { invitations } = useTenantData();
  const join = useAppStore((state) => state.joinOrganization);
  const navigate = useNavigate();
  return (
    <AuthShell title="Organization invitations" description="Accept an invitation to access that organization.">
      <div className="form-stack">
        {invitations.map((organization) => (
          <div className="organization-option" key={organization.id}>
            <span className="tile"><Building2 size={19} /></span><strong>{organization.name}</strong>
            <Button size="sm" onClick={() => { if (join(organization.id)) navigate('/'); }}>Accept</Button>
          </div>
        ))}
        {!invitations.length && <p className="demo-note">There are no pending invitations for this account.</p>}
      </div>
      <Link className="text-link auth-links" to="/select-organization"><ArrowLeft size={16} /> Back to organizations</Link>
    </AuthShell>
  );
}

