import { Prisma } from '@prisma/client';
import type { MemberSearchFilter } from '@arasaka/shared';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ForbiddenError, ValidationError } from '../errors';
import { audit, requirePermission } from './audit';
import { csvCell } from './logging';

const DAY = 86_400_000;
export const EXPORT_MEMBERS_LIMIT = 5000;
export const MAX_BULK_FROM_FILTER = 25;

export interface MemberRow {
  userId: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  joinedAt: Date | null;
  leftAt: Date | null;
  roleIds: string[];
  sanctionCount: number;
  tags: string[] | null;
  lastActivityAt: Date | null;
  messageCount: number | null;
  category: string | null;
  trustLevel: number | null;
  watchStatus: string | null;
}

interface Dbrow {
  userId: string; username: string; displayName: string | null; avatar: string | null; joinedAt: Date | null; leftAt: Date | null;
  roleIds: string[]; lastActivityAt: Date | null; messageCount: number; category: string | null; trustLevel: number; watchStatus: string;
}

const encode = (offset: number) => Buffer.from(`o:${offset}`).toString('base64url');
function decode(cursor: string | undefined): number {
  if (!cursor) return 0;
  const m = /^o:(\d{1,9})$/.exec(Buffer.from(cursor, 'base64url').toString());
  if (!m) throw new ValidationError('Curseur de pagination invalide.');
  return Number(m[1]);
}

async function conditions(ctx: ServiceContext, actor: Actor, f: MemberSearchFilter): Promise<Prisma.Sql> {
  const grants = await ctx.grantsFor(actor);
  const need = (cond: boolean, key: string, label: string) => {
    if (cond && !grants.has(key as never)) throw new ForbiddenError(`Le filtre « ${label} » exige la permission ${key}.`);
  };
  need(f.tag !== undefined, 'member.tags', 'étiquette');
  need(f.category !== undefined, 'member.profile', 'catégorie');
  need(f.hasNote !== undefined, 'member.note', 'note interne');
  need(f.inactiveForDays !== undefined || f.minMessages !== undefined || f.hasVoice !== undefined, 'activity.read', 'activité');
  need(f.minSanctions !== undefined || f.minWarns !== undefined || f.hasActiveTimeout !== undefined, 'sanction.view', 'sanctions');

  const g = ctx.guildId;
  const now = ctx.now();
  const c: Prisma.Sql[] = [Prisma.sql`p."guildId" = ${g}`, Prisma.sql`p."erasedAt" IS NULL`];
  const q = f.query?.trim();
  if (q) {
    const like = `%${q.replaceAll(/[%_\\]/g, '\\$&')}%`;
    c.push(Prisma.sql`(p."username" ILIKE ${like} OR p."displayName" ILIKE ${like} OR p."userId" = ${q})`);
  }
  if (f.roleId) c.push(Prisma.sql`${f.roleId} = ANY(p."roleIds")`);
  if (f.joinedAfter) c.push(Prisma.sql`p."joinedAt" >= ${f.joinedAfter}`);
  if (f.joinedBefore) c.push(Prisma.sql`p."joinedAt" <= ${f.joinedBefore}`);
  if (f.minTenureDays !== undefined) c.push(Prisma.sql`p."joinedAt" <= ${new Date(now.getTime() - f.minTenureDays * DAY)}`);
  if (f.minSanctions !== undefined) c.push(Prisma.sql`(SELECT count(*) FROM "Sanction" s WHERE s."guildId" = p."guildId" AND s."targetId" = p."userId") >= ${f.minSanctions}`);
  if (f.minWarns !== undefined) c.push(Prisma.sql`(SELECT count(*) FROM "Sanction" s WHERE s."guildId" = p."guildId" AND s."targetId" = p."userId" AND s."type" = 'WARN' AND s."status" = 'ACTIVE') >= ${f.minWarns}`);
  if (f.hasActiveTimeout) c.push(Prisma.sql`EXISTS (SELECT 1 FROM "Sanction" s WHERE s."guildId" = p."guildId" AND s."targetId" = p."userId" AND s."type" = 'TIMEOUT' AND s."status" = 'ACTIVE' AND s."expiresAt" > ${now})`);
  if (f.tag) c.push(Prisma.sql`EXISTS (SELECT 1 FROM "MemberTag" t WHERE t."guildId" = p."guildId" AND t."userId" = p."userId" AND t."tag" = ${f.tag})`);
  if (f.category) c.push(Prisma.sql`p."category" = ${f.category}`);
  if (f.hasNote !== undefined) c.push(f.hasNote
    ? Prisma.sql`EXISTS (SELECT 1 FROM "StaffNote" n WHERE n."guildId" = p."guildId" AND n."targetId" = p."userId")`
    : Prisma.sql`NOT EXISTS (SELECT 1 FROM "StaffNote" n WHERE n."guildId" = p."guildId" AND n."targetId" = p."userId")`);
  // Un membre sans aucune activité enregistrée compte comme inactif.
  if (f.inactiveForDays !== undefined) c.push(Prisma.sql`(p."lastActivityAt" IS NULL OR p."lastActivityAt" < ${new Date(now.getTime() - f.inactiveForDays * DAY)})`);
  if (f.minMessages !== undefined) c.push(Prisma.sql`p."messageCount" >= ${f.minMessages}`);
  if (f.hasVoice !== undefined) c.push(f.hasVoice
    ? Prisma.sql`EXISTS (SELECT 1 FROM "VoiceSession" v WHERE v."guildId" = p."guildId" AND v."userId" = p."userId")`
    : Prisma.sql`NOT EXISTS (SELECT 1 FROM "VoiceSession" v WHERE v."guildId" = p."guildId" AND v."userId" = p."userId")`);
  if (f.status === 'present') c.push(Prisma.sql`p."leftAt" IS NULL`);
  if (f.status === 'left') c.push(Prisma.sql`p."leftAt" IS NOT NULL`);
  return Prisma.join(c, ' AND ');
}

function orderBy(sort: MemberSearchFilter['sort']): Prisma.Sql {
  switch (sort) {
    case 'joined_asc': return Prisma.sql`p."joinedAt" ASC NULLS LAST, p."userId" ASC`;
    case 'name': return Prisma.sql`p."username" ASC, p."userId" ASC`;
    case 'activity_desc': return Prisma.sql`p."lastActivityAt" DESC NULLS LAST, p."userId" ASC`;
    case 'messages_desc': return Prisma.sql`p."messageCount" DESC, p."userId" ASC`;
    default: return Prisma.sql`p."joinedAt" DESC NULLS LAST, p."userId" ASC`;
  }
}

/** Recherche multi-critères. Pagination par curseur opaque ; `total` seulement si `withTotal` (comptage coûteux). */
export async function searchMembers(
  ctx: ServiceContext,
  actor: Actor,
  f: MemberSearchFilter,
  paging: { cursor?: string | undefined; limit?: number | undefined; withTotal?: boolean | undefined } = {},
): Promise<{ items: MemberRow[]; nextCursor: string | null; total: number | null }> {
  await requirePermission(ctx, actor, 'member.view');
  const grants = await ctx.grantsFor(actor);
  // Trier par activité révèle un classement de données protégées : même permission que leur lecture.
  if ((f.sort === 'activity_desc' || f.sort === 'messages_desc') && !grants.has('activity.read')) await requirePermission(ctx, actor, 'activity.read');
  const where = await conditions(ctx, actor, f);
  const limit = Math.min(Math.max(paging.limit ?? 25, 1), 100);
  const offset = decode(paging.cursor);
  const rows = await ctx.prisma.$queryRaw<Dbrow[]>`
    SELECT p."userId", p."username", p."displayName", p."avatar", p."joinedAt", p."leftAt", p."roleIds", p."lastActivityAt", p."messageCount", p."category", p."trustLevel", p."watchStatus"
    FROM "MemberProfile" p WHERE ${where} ORDER BY ${orderBy(f.sort)} LIMIT ${limit + 1} OFFSET ${offset}`;
  const page = rows.slice(0, limit);
  const ids = page.map((r) => r.userId);
  const [sanctions, tags, total] = await Promise.all([
    ctx.prisma.sanction.groupBy({ by: ['targetId'], where: { guildId: ctx.guildId, targetId: { in: ids } }, _count: { _all: true } }),
    grants.has('member.tags') ? ctx.prisma.memberTag.findMany({ where: { guildId: ctx.guildId, userId: { in: ids } }, orderBy: { tag: 'asc' } }) : Promise.resolve(null),
    paging.withTotal ? ctx.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "MemberProfile" p WHERE ${where}`.then((r) => Number(r[0]?.n ?? 0)) : Promise.resolve(null),
  ]);
  const sMap = new Map(sanctions.map((s) => [s.targetId, s._count._all]));
  const canActivity = grants.has('activity.read');
  const canProfile = grants.has('member.profile');
  const items = page.map<MemberRow>((r) => ({
    userId: r.userId, username: r.username, displayName: r.displayName, avatar: r.avatar, joinedAt: r.joinedAt, leftAt: r.leftAt, roleIds: r.roleIds,
    sanctionCount: grants.has('sanction.view') ? (sMap.get(r.userId) ?? 0) : 0,
    tags: tags ? tags.filter((t) => t.userId === r.userId).map((t) => t.tag) : null,
    lastActivityAt: canActivity ? r.lastActivityAt : null,
    messageCount: canActivity ? r.messageCount : null,
    category: canProfile ? r.category : null,
    trustLevel: canProfile ? r.trustLevel : null,
    watchStatus: canProfile ? r.watchStatus : null,
  }));
  return { items, nextCursor: rows.length > limit ? encode(offset + limit) : null, total };
}

/** Export CSV : uniquement les colonnes que l'acteur a le droit de voir. */
export async function exportMembers(ctx: ServiceContext, actor: Actor, f: MemberSearchFilter): Promise<{ contentType: string; filename: string; body: string }> {
  await requirePermission(ctx, actor, 'activity.export');
  const grants = await ctx.grantsFor(actor);
  const where = await conditions(ctx, actor, f);
  const rows = await ctx.prisma.$queryRaw<(Dbrow & { notes: bigint })[]>`
    SELECT p."userId", p."username", p."displayName", p."avatar", p."joinedAt", p."leftAt", p."roleIds", p."lastActivityAt", p."messageCount", p."category", p."trustLevel", p."watchStatus",
      (SELECT count(*) FROM "StaffNote" n WHERE n."guildId" = p."guildId" AND n."targetId" = p."userId") AS notes
    FROM "MemberProfile" p WHERE ${where} ORDER BY ${orderBy(f.sort)} LIMIT ${EXPORT_MEMBERS_LIMIT}`;
  const ids = rows.map((r) => r.userId);
  const sanctions = grants.has('sanction.view') ? await ctx.prisma.sanction.groupBy({ by: ['targetId'], where: { guildId: ctx.guildId, targetId: { in: ids } }, _count: { _all: true } }) : [];
  const tags = grants.has('member.tags') ? await ctx.prisma.memberTag.findMany({ where: { guildId: ctx.guildId, userId: { in: ids } } }) : [];
  const cols: [string, (r: Dbrow & { notes: bigint }) => unknown][] = [
    ['id', (r) => r.userId], ['pseudo', (r) => r.username], ['nom_affiche', (r) => r.displayName],
    ['arrivee', (r) => r.joinedAt?.toISOString()], ['depart', (r) => r.leftAt?.toISOString()], ['roles', (r) => r.roleIds.join(' ')],
  ];
  if (grants.has('sanction.view')) cols.push(['sanctions', (r) => sanctions.find((s) => s.targetId === r.userId)?._count._all ?? 0]);
  if (grants.has('activity.read')) cols.push(['messages', (r) => r.messageCount], ['derniere_activite', (r) => r.lastActivityAt?.toISOString()]);
  if (grants.has('member.tags')) cols.push(['etiquettes', (r) => tags.filter((t) => t.userId === r.userId).map((t) => t.tag).join(' ')]);
  if (grants.has('member.profile')) cols.push(['categorie', (r) => r.category], ['confiance', (r) => r.trustLevel], ['surveillance', (r) => r.watchStatus]);
  if (grants.has('member.note')) cols.push(['notes', (r) => Number(r.notes)]);
  await audit(ctx, { actor, action: 'members.export', meta: { rows: rows.length, columns: cols.map(([n]) => n), filter: f } });
  const body = `${cols.map(([n]) => n).join(',')}\n${rows.map((r) => cols.map(([, fn]) => csvCell(fn(r))).join(',')).join('\n')}\n`;
  return { contentType: 'text/csv; charset=utf-8', filename: `membres-${ctx.now().toISOString().slice(0, 10)}.csv`, body };
}

/** Résout un filtre en cibles d'une action groupée (≤ 25, sinon refus : on ne cible jamais « tout le serveur »). */
export async function resolveBulkTargets(ctx: ServiceContext, actor: Actor, f: MemberSearchFilter): Promise<string[]> {
  const res = await searchMembers(ctx, actor, { ...f, status: f.status ?? 'present' }, { limit: MAX_BULK_FROM_FILTER });
  if (res.nextCursor) throw new ValidationError(`Ce filtre désigne plus de ${MAX_BULK_FROM_FILTER} membres : affinez-le avant une action groupée.`);
  return res.items.map((i) => i.userId);
}

export interface MemberIdentity { userId: string; username: string; displayName: string | null; avatar: string | null }
export const MAX_LOOKUP_IDS = 100;

/** Résout des identifiants en noms et avatars pour l'affichage (journal d'audit, listes). Les membres effacés ou inconnus sont absents du résultat. */
export async function lookupMembers(ctx: ServiceContext, actor: Actor, ids: string[]): Promise<MemberIdentity[]> {
  await requirePermission(ctx, actor, 'member.view');
  const unique = [...new Set(ids.filter((i) => /^\d{5,25}$/.test(i)))].slice(0, MAX_LOOKUP_IDS);
  if (unique.length === 0) return [];
  return ctx.prisma.memberProfile.findMany({
    where: { guildId: ctx.guildId, userId: { in: unique }, erasedAt: null },
    select: { userId: true, username: true, displayName: true, avatar: true },
  });
}
