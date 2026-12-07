export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface MemberView {
  userId: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  joinedAt: string | null;
  leftAt: string | null;
  roleIds: string[];
}

export interface SanctionRow {
  id: string;
  caseNumber: number;
  type: string;
  status: string;
  targetId: string;
  moderatorId: string;
  reason: string | null;
  source: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface Note {
  id: string;
  authorId: string;
  content: string;
  createdAt: string;
}

export interface MemberProfile {
  userId: string;
  present: boolean;
  banned: boolean;
  username: string;
  displayName: string | null;
  nickname: string | null;
  avatar: string | null;
  banner: string | null;
  joinedAt: string | null;
  accountCreatedAt: string | null;
  leftAt: string | null;
  roleIds: string[];
  timeoutUntil: string | null;
  isBot: boolean;
  sanctions: SanctionRow[] | null;
  activeWarns: number | null;
  notes: Note[] | null;
  tags: string[] | null;
  category: string | null;
  trustLevel: number | null;
  watchStatus: string | null;
  messageCount: number | null;
  lastActivityAt: string | null;
  presence: string | null;
  nicknameHistory: { id: string; oldNick: string | null; newNick: string | null; at: string }[] | null;
  moderationStatus: { activeWarns: number; timeoutUntil: string | null; banned: boolean } | null;
  staffInterventions: number | null;
}

export interface MemberRow {
  userId: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  joinedAt: string | null;
  leftAt: string | null;
  roleIds: string[];
  sanctionCount: number;
  tags: string[] | null;
  lastActivityAt: string | null;
  messageCount: number | null;
  category: string | null;
  trustLevel: number | null;
  watchStatus: string | null;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
  total?: number | null;
}

export type TimelineCategory = 'member' | 'message' | 'voice' | 'role' | 'nickname' | 'sanction' | 'note' | 'staff' | 'ticket' | 'automation';

export interface TimelineItem {
  id: string;
  at: string;
  category: TimelineCategory;
  type: string;
  title: string;
  actorId: string | null;
  origin: 'discord' | 'inferred' | 'staff' | 'system';
  caseNumber?: number;
  data: Record<string, unknown>;
}

export interface Analytics {
  messages: { total: number; byDay: { day: string; count: number }[]; byHour: number[]; byWeekday: number[]; topChannels: { channelId: string; count: number }[] };
  voice: { sessions: number; totalSec: number; byDay: { day: string; totalSec: number }[] };
  joins: { at: string; kind: string }[];
  roleEvolution: { id: string; roleId: string; kind: string; at: string }[];
  sanctionEvolution: { day: string; count: number }[];
  comparison?: Record<'messages' | 'voiceSec' | 'sanctions', { current: number; previous: number; diff: number; pct: number | null }>;
  observed: { messagesSince: string | null };
}

export interface ActivitySummary {
  messageCount: number;
  lastActivityAt: string | null;
  messagesLast7Days: number;
  messagesLast30Days: number;
  voiceSessions: number;
  voiceTotalSec: number;
  inVoiceNow: boolean;
  observedSince: string | null;
}

export interface AuditRowDto {
  id: string;
  at: string;
  actorId: string;
  targetId: string | null;
  action: string;
  code: string;
  source: string;
  outcome: string;
  reason: string | null;
  oldValue: unknown;
  newValue: unknown;
  correlationId: string | null;
  commandId: string | null;
  meta: unknown;
  ip?: string | null;
  userAgent?: string | null;
}

export interface StaffRowDto {
  actorId: string;
  warns: number; timeouts: number; kicks: number; bans: number; unbans: number; roleChanges: number; notes: number; adminActions: number; total: number;
  byBucket: { bucket: string; count: number }[];
}

export interface Overview {
  guild: { id: string; name: string; iconUrl: string | null; memberCount: number };
  activeSanctions: number | null;
  members: { at: string; memberCount: number; joins: number; leaves: number }[];
  sanctionsByDay: { day: string; counts: Record<string, number> }[] | null;
  sanctionsByType: Record<string, number> | null;
}
