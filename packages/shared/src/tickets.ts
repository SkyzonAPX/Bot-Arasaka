import { z } from 'zod';

const snowflake = z.string().regex(/^\d{5,25}$/, 'Identifiant Discord invalide');

export const ticketCategoryBodySchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().max(200).optional(),
  staffRoleIds: z.array(snowflake).max(10).optional(),
  parentChannelId: snowflake.nullable().optional(),
  maxOpenPerUser: z.number().int().min(1).max(10).optional(),
  welcomeMessage: z.string().max(1500).nullable().optional(),
  enabled: z.boolean().optional(),
});
export const ticketCategoryPatchSchema = ticketCategoryBodySchema.partial();

export const ticketListQuerySchema = z.object({
  status: z.enum(['open', 'closed']).optional(),
  categoryId: z.string().optional(),
  openerId: snowflake.optional(),
  assigneeId: snowflake.optional(),
  page: z.coerce.number().int().min(0).default(0),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const ticketAssignBodySchema = z.object({ assigneeId: snowflake.nullable() });
export const ticketParticipantBodySchema = z.object({ userId: snowflake });
export const ticketCloseBodySchema = z.object({ reason: z.string().max(300).optional() });
export const ticketPanelBodySchema = z.object({ channelId: snowflake });
