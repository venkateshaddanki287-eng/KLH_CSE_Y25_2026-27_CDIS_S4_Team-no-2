# CloudSpace

CloudSpace is a browser-based multi-tenant SaaS demo. It includes a dashboard, workspaces, projects and tasks, team members, and settings.

## Run locally

```sh
npm install
npm run dev
```

Open the URL Vite prints and choose **Try the demo**. Use the organization picker to switch between **Tech Solutions** and **Creative Studio**. To start with your own data, register a new account or choose **Manage organizations…** in the picker and create an organization.

Admins manage the organization and team. Managers manage workspaces, projects, and tasks. Members can update tasks assigned to them. To demonstrate invitations, invite a new email from Team Members, sign out, sign in with that email in the same browser, and accept the invitation.

This demo stores data in browser storage and simulates email sign-in, invitations, and account recovery. Production authentication and tenant isolation require a backend. See [Architecture](ARCHITECTURE.md).

```sh
npm run lint
npm run build
```
