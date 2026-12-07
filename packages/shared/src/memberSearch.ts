import { z } from 'zod';

export const MEMBER_SORTS = ['joined_desc', 'joined_asc', 'name', 'activity_desc', 'messages_desc'] as const;

/** Filtres combinables (ET logique) : même schéma pour la liste, l'export et les actions groupées. */
export const memberSearchFilterSchema = z.object({
  query: z.string().trim().max(100).optional(),
  roleId: z.string().regex(/^\d{5,25}$/).optional(),
  joinedAfter: z.coerce.date().optional(),
  joinedBefore: z.coerce.date().optional(),
  minTenureDays: z.coerce.number().int().min(0).max(36500).optional(),
  minSanctions: z.coerce.number().int().min(0).max(1000).optional(),
  minWarns: z.coerce.number().int().min(0).max(1000).optional(),
  hasActiveTimeout: z.coerce.boolean().optional(),
  tag: z.string().trim().toLowerCase().max(32).optional(),
  category: z.string().trim().max(40).optional(),
  hasNote: z.coerce.boolean().optional(),
  inactiveForDays: z.coerce.number().int().min(1).max(3650).optional(),
  minMessages: z.coerce.number().int().min(0).optional(),
  hasVoice: z.coerce.boolean().optional(),
  status: z.enum(['present', 'left']).optional(),
  sort: z.enum(MEMBER_SORTS).optional(),
});
export type MemberSearchFilter = z.infer<typeof memberSearchFilterSchema>;
