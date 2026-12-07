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
}

export interface Overview {
  guild: { id: string; name: string; iconUrl: string | null; memberCount: number };
  activeSanctions: number | null;
  members: { at: string; memberCount: number; joins: number; leaves: number }[];
  sanctionsByDay: { day: string; counts: Record<string, number> }[] | null;
  sanctionsByType: Record<string, number> | null;
}
