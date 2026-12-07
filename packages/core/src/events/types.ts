/** Carte des événements applicatifs. Les modules ajoutent ici leurs propres événements. */
export interface EventMap {
  'config.changed': { module: string };
  'audit.recorded': { action: string; actorId: string; outcome: string; targetId?: string };
  'sanction.created': { sanctionId: string; caseNumber: number; type: string; targetId: string; moderatorId: string };
  'sanction.reverted': { sanctionId: string; caseNumber: number; by: string };
  'member.joined': { userId: string; username: string };
  'member.left': { userId: string; username: string };
  'security.alert': { kind: string; level: string; summary: string };
  'ticket.updated': { ticketId: string; status: string };
  'bot.status': { online: boolean; pingMs?: number };
}

export type EventType = keyof EventMap;

export type AppEvent = {
  [K in EventType]: { type: K; guildId: string; at: Date; data: EventMap[K] };
}[EventType];

export type EventOf<K extends EventType> = Extract<AppEvent, { type: K }>;
