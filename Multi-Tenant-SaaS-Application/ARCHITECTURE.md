# CloudSpace architecture

CloudSpace uses React, React Router, and Zustand. The existing data service stores the session, theme, and dataset under their original browser storage keys. Saved memberships and task statuses from the older interface load under the simplified roles and statuses. Existing records and their relationships are preserved.

Every membership, workspace, project, and task belongs to an organization. The active organization must have an active membership for the signed-in user. The selector filters reads by that organization, and the store checks membership, roles, and related records before committing writes. Members see their assigned tasks. Invitations grant access after the invitee signs in and accepts. Organization changes and core mutations continue to write an internal audit record.

The demo uses email addresses to select local accounts and stores all organizations' data in the same browser. Anyone who can access browser storage can read or change this data. Production deployment would require verified sign-in, server-side authorization, and database-enforced tenant isolation.
