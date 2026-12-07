export const TIMELINE_CATEGORIES = ['member', 'message', 'voice', 'role', 'nickname', 'sanction', 'note', 'staff', 'ticket', 'automation'] as const;
export type TimelineCategory = (typeof TIMELINE_CATEGORIES)[number];

/** Présentation (libellé, icône lucide, couleur) partagée par le site et les embeds. */
export const TIMELINE_CATEGORY_META: Record<TimelineCategory, { label: string; icon: string; color: string }> = {
  member: { label: 'Arrivées et départs', icon: 'UserRound', color: '#38bdf8' },
  message: { label: 'Messages', icon: 'MessageSquare', color: '#a3a3a3' },
  voice: { label: 'Vocal', icon: 'Mic', color: '#34d399' },
  role: { label: 'Rôles', icon: 'Shield', color: '#a78bfa' },
  nickname: { label: 'Pseudonymes', icon: 'IdCard', color: '#f59e0b' },
  sanction: { label: 'Sanctions', icon: 'Gavel', color: '#ef4444' },
  note: { label: 'Notes du staff', icon: 'StickyNote', color: '#fbbf24' },
  staff: { label: 'Actions du staff', icon: 'UserCog', color: '#f472b6' },
  ticket: { label: 'Tickets', icon: 'Ticket', color: '#22d3ee' },
  automation: { label: 'Automatisations', icon: 'Bot', color: '#94a3b8' },
};

export type TimelineOrigin = 'discord' | 'inferred' | 'staff' | 'system';

export interface TimelineItem {
  id: string;
  at: Date;
  category: TimelineCategory;
  type: string;
  title: string;
  actorId: string | null;
  origin: TimelineOrigin;
  caseNumber?: number | undefined;
  data: Record<string, unknown>;
}
