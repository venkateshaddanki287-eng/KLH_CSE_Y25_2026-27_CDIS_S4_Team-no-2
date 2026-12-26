import { z } from 'zod';
import { isValidId } from './id.js';

const optionalClientId = z
  .string()
  .trim()
  .refine(isValidId, { message: 'Invalid identifier format.' })
  .optional();

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address.').max(254);

export const nameSchema = z.string().trim().min(1, 'Name is required.').max(100);
export const orgNameSchema = z.string().trim().min(1, 'Enter an organization name.').max(100);
export const descriptionSchema = z.string().trim().max(500).default('');
export const passwordSchema = z.string().min(8, 'Password must be at least 8 characters.').max(128);

export const roleSchema = z.enum(['admin', 'manager', 'member']);
export const taskStatusSchema = z.enum(['todo', 'in_progress', 'completed']);
export const workspaceVisibilitySchema = z.enum(['public', 'private']);

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  organizationName: orgNameSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.'),
});

export const demoLoginSchema = z.object({
  email: emailSchema,
});

export const demoSignupSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  organizationName: orgNameSchema,
  userId: optionalClientId,
  organizationId: optionalClientId,
  workspaceId: optionalClientId,
  membershipId: optionalClientId,
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(10, 'Reset token is required.'),
  newPassword: passwordSchema,
});

export const switchOrganizationSchema = z.object({
  organizationId: z.string().trim().refine(isValidId, { message: 'Invalid organization id.' }),
});

export const updateUserSchema = z.object({
  name: nameSchema,
  email: emailSchema,
});

export const createOrganizationSchema = z.object({
  id: optionalClientId,
  workspaceId: optionalClientId,
  membershipId: optionalClientId,
  name: orgNameSchema,
  description: descriptionSchema,
});

export const updateOrganizationSchema = z.object({
  name: orgNameSchema,
  description: descriptionSchema,
  settings: z
    .object({
      allowMemberInvites: z.boolean(),
      defaultWorkspaceVisibility: workspaceVisibilitySchema.optional(),
    })
    .optional(),
});

export const inviteMemberSchema = z.object({
  id: optionalClientId,
  userId: optionalClientId,
  name: nameSchema,
  email: emailSchema,
  role: roleSchema,
});

export const updateMembershipSchema = z.object({
  role: roleSchema,
});

export const createWorkspaceSchema = z.object({
  id: optionalClientId,
  name: z.string().trim().min(1, 'Workspace name is required.').max(100),
  description: descriptionSchema,
  isPrivate: z.boolean().default(false),
});

export const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(1, 'Workspace name is required.').max(100),
  description: descriptionSchema,
  isPrivate: z.boolean(),
});

export const createProjectSchema = z.object({
  id: optionalClientId,
  workspaceId: z.string().trim().refine(isValidId, { message: 'Choose a valid workspace.' }),
  name: z.string().trim().min(1, 'Project name is required.').max(100),
  description: descriptionSchema,
});

export const updateProjectSchema = z.object({
  workspaceId: z.string().trim().refine(isValidId, { message: 'Choose a valid workspace.' }).optional(),
  name: z.string().trim().min(1, 'Project name is required.').max(100),
  description: descriptionSchema,
});

export const createTaskSchema = z.object({
  id: optionalClientId,
  projectId: z.string().trim().refine(isValidId, { message: 'Choose a valid project.' }),
  title: z.string().trim().min(1, 'Task title is required.').max(150),
  description: descriptionSchema,
  assigneeId: z.string().trim().max(85).default(''),
  dueDate: z.string().trim().max(40).default(''),
});

export const updateTaskSchema = z.object({
  title: z.string().trim().min(1, 'Task title is required.').max(150),
  description: descriptionSchema,
  assigneeId: z.string().trim().max(85).default(''),
  dueDate: z.string().trim().max(40).default(''),
});

export const moveTaskSchema = z.object({
  status: taskStatusSchema,
});

export const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  actionType: z.string().trim().max(100).optional(),
});

export const createDocumentSchema = z.object({
  workspaceId: z.string().trim().refine(isValidId, { message: 'Invalid workspace id.' }).nullable().optional(),
  projectId: z.string().trim().refine(isValidId, { message: 'Invalid project id.' }).nullable().optional(),
  taskId: z.string().trim().refine(isValidId, { message: 'Invalid task id.' }).nullable().optional(),
  fileName: z.string().trim().min(1, 'File name is required.').max(200),
  mimeType: z.string().trim().min(1, 'MIME type is required.').max(120),
  sizeBytes: z.coerce.number().int().min(1, 'File size must be greater than zero.'),
});
