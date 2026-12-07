import { z } from 'zod';

export const internalRoleSchema = z.enum(['SUPER_ADMIN', 'ADMIN', 'MOD_LEAD', 'MODERATOR', 'SUPPORT', 'READER']);

const permissionList = z.array(z.string().min(1).max(64)).max(64).default([]);

export const grantAccessBodySchema = z.object({
  role: internalRoleSchema,
  overrides: z.object({ grant: permissionList, deny: permissionList }).optional(),
});
export type GrantAccessBody = z.infer<typeof grantAccessBodySchema>;

export const roleMappingBodySchema = z.object({ role: internalRoleSchema });
export type RoleMappingBody = z.infer<typeof roleMappingBodySchema>;
