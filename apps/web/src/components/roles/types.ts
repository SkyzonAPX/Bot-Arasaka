export interface Role {
  id: string; name: string; color: number; position: number; managed: boolean; hoist: boolean; mentionable: boolean;
  permissions: string[]; dangerous: string[]; memberCount: number;
}

export const toHex = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
export const fromHex = (h: string): number => parseInt(h.slice(1), 16);
export const COLOR_PRESETS = ['#e74c3c', '#e67e22', '#f1c40f', '#2ecc71', '#1abc9c', '#3498db', '#9b59b6', '#e91e63', '#95a5a6', '#607d8b'];
