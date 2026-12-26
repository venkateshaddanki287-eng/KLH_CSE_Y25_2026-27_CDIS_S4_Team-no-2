import { ArrowUpRight, Building2, ChevronDown, CircleHelp, Cloud, FolderKanban, Layers3, LayoutDashboard, LogOut, Moon, Settings, Sun, Users } from 'lucide-react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { useTenantData } from '@/hooks/useTenantData';
import { ROLE_LABELS } from '@/lib/permissions';
import { useAppStore } from '@/store/useAppStore';

const navigation = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/workspaces', label: 'Workspaces', icon: Layers3 },
  { to: '/projects', label: 'Projects & Tasks', icon: FolderKanban },
  { to: '/team', label: 'Team Members', icon: Users },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Brand({ to = '/' }: { to?: string }) {
  return <Link to={to} className="brand"><span className="brand-mark"><Cloud size={22} strokeWidth={2.4} /></span>CloudSpace</Link>;
}

export function AppShell() {
  const { activeOrg, currentUser, currentMembership, availableOrganizations, invitations } = useTenantData();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const switchOrganization = useAppStore((state) => state.switchOrganization);
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const logout = useAppStore((state) => state.logout);
  if (!activeOrg || !currentUser || !currentMembership) return <Navigate to="/select-organization" replace />;
  const currentPage = navigation.find(({ to }) => to === pathname)?.label;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <div className="organization-picker">
          <Building2 size={16} aria-hidden />
          <select aria-label="Switch organization" value={activeOrg.id} onChange={(event) => {
            if (event.target.value === 'manage') navigate('/select-organization');
            else if (switchOrganization(event.target.value)) navigate(pathname, { replace: true });
          }}>
            {availableOrganizations.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
            <option value="manage">Manage organizations…</option>
          </select>
          <ChevronDown size={14} aria-hidden />
        </div>
        <nav aria-label="Main navigation">
          {navigation.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} title={label}>
              <Icon size={19} strokeWidth={1.85} /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <Link className="demo-link" to="/settings#demo"><CircleHelp size={17} /> About this demo <ArrowUpRight size={14} /></Link>
          <div className="sidebar-account">
            <Avatar name={currentUser.name} color={currentUser.avatarColor} />
            <div><strong>{currentUser.name}</strong><span>{ROLE_LABELS[currentMembership.role]}</span></div>
            <Button variant="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut size={16} /></Button>
          </div>
        </div>
      </aside>
      <div className="app-main">
        <header className="topbar">
          <div className="topbar-location"><span>{activeOrg.name}</span>{currentPage && <><ChevronDown size={14} className="breadcrumb-arrow" /><strong>{currentPage}</strong></>}</div>
          <div className="topbar-actions">
            {invitations.length > 0 && <Link className="text-link" to="/join-organization">Invitations ({invitations.length})</Link>}
            <Button variant="outline" size="icon" aria-label={theme === 'light' ? 'Use dark mode' : 'Use light mode'} title="Change appearance"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}</Button>
            <Button className="mobile-signout" variant="ghost" size="icon" aria-label="Sign out" onClick={logout}><LogOut size={17} /></Button>
          </div>
        </header>
        <main className="content" key={activeOrg.id}><Outlet /></main>
      </div>
    </div>
  );
}

