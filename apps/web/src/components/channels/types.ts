export interface Channel {
  id: string; name: string; type: 'text' | 'voice' | 'category' | 'forum' | 'other'; parentId?: string; position?: number;
  topic?: string; nsfw?: boolean; slowmodeSeconds?: number; userLimit?: number; bitrate?: number; announcement?: boolean;
}
export interface RoleLite { id: string; name: string; color: number }

export const SLOWMODES: readonly (readonly [string, string])[] = [['0', 'Off'], ['5', '5 s'], ['10', '10 s'], ['30', '30 s'], ['60', '1 min'], ['300', '5 min'], ['3600', '1 h'], ['21600', '6 h']];
export const KIND_LABEL: Record<string, string> = { text: 'Texte', voice: 'Vocal', category: 'Catégorie', forum: 'Forum', announcement: 'Annonces', other: 'Autre' };
export const kindOf = (c: Channel): string => (c.announcement ? 'announcement' : c.type);
