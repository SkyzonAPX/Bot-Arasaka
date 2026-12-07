import { createHash } from 'node:crypto';
import type { ServiceContext } from '@arasaka/core';
import { newToken } from './csrf';

type PrismaClient = ServiceContext['prisma'];

export const SESSION_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
/** Évite une écriture en base à chaque requête. */
const SLIDE_AFTER_MS = 60 * 1000;

export function hashSessionId(cookieValue: string): string {
  return createHash('sha256').update(cookieValue).digest('hex');
}

export interface CreatedSession {
  cookieValue: string;
  csrfToken: string;
  expiresAt: Date;
}

export async function createSession(
  prisma: PrismaClient,
  userId: string,
  now: Date,
  meta: { ip?: string | undefined; userAgent?: string | undefined } = {},
): Promise<CreatedSession> {
  const cookieValue = newToken();
  const csrfToken = newToken();
  const expiresAt = new Date(now.getTime() + SESSION_IDLE_MS);
  await prisma.session.create({
    data: {
      id: hashSessionId(cookieValue),
      userId,
      csrfToken,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      absoluteExpiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS),
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    },
  });
  return { cookieValue, csrfToken, expiresAt };
}

export interface VerifiedSession {
  id: string;
  csrfToken: string;
  user: { id: string; username: string; globalName: string | null; avatar: string | null };
}

/** Renvoie la session si elle est valide (non révoquée, non expirée), et prolonge l'inactivité. */
export async function verifySession(
  prisma: PrismaClient,
  cookieValue: string,
  now: Date,
): Promise<VerifiedSession | null> {
  const row = await prisma.session.findUnique({
    where: { id: hashSessionId(cookieValue) },
    include: { user: true },
  });
  if (!row || row.revokedAt) return null;
  if (now >= row.expiresAt || now >= row.absoluteExpiresAt) return null;
  if (now.getTime() - row.lastSeenAt.getTime() > SLIDE_AFTER_MS) {
    const slid = new Date(Math.min(now.getTime() + SESSION_IDLE_MS, row.absoluteExpiresAt.getTime()));
    await prisma.session.update({ where: { id: row.id }, data: { lastSeenAt: now, expiresAt: slid } });
  }
  return {
    id: row.id,
    csrfToken: row.csrfToken,
    user: {
      id: row.user.id,
      username: row.user.username,
      globalName: row.user.globalName,
      avatar: row.user.avatar,
    },
  };
}

export async function revokeSession(prisma: PrismaClient, id: string, now: Date): Promise<void> {
  await prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now } });
}

export async function listSessions(prisma: PrismaClient, userId: string, now: Date) {
  return prisma.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: now }, absoluteExpiresAt: { gt: now } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, createdAt: true, lastSeenAt: true, ip: true, userAgent: true },
  });
}
