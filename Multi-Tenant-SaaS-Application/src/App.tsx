import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAppStore } from '@/store/useAppStore';
import { AppShell } from '@/layouts/AppShell';
import { ToastViewport } from '@/components/ui/ToastViewport';
import {
  LoginPage, SignupPage, ForgotPasswordPage, OrganizationSelectionPage, CreateOrganizationPage, JoinOrganizationPage,
} from '@/pages/auth/AuthPages';
import { OverviewPage } from '@/pages/OverviewPage';
import { WorkspacesPage } from '@/pages/WorkspacesPage';
import { ProjectsPage } from '@/pages/ProjectsPage';
import { TeamPage } from '@/pages/TeamPage';
import { SettingsPage } from '@/pages/SettingsPage';

function ProtectedRoute() {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  return isAuthenticated ? <Outlet /> : <Navigate to="/login" replace />;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/select-organization" element={<OrganizationSelectionPage />} />
          <Route path="/create-organization" element={<CreateOrganizationPage />} />
          <Route path="/join-organization" element={<JoinOrganizationPage />} />
          <Route path="/" element={<AppShell />}>
            <Route index element={<OverviewPage />} />
            <Route path="workspaces" element={<WorkspacesPage />} />
            <Route path="workspaces/:workspaceId" element={<Navigate to="/workspaces" replace />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="my-tasks" element={<Navigate to="/projects" replace />} />
            <Route path="team" element={<TeamPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ToastViewport />
    </BrowserRouter>
  );
}

export default App;
