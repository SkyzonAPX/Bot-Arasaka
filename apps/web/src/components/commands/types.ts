export type OptionType = 'string' | 'integer' | 'number' | 'boolean' | 'user' | 'channel' | 'role';
export interface CmdOption { name: string; description: string; type: OptionType; required: boolean }
export type CmdAction =
  | { type: 'reply'; content: string }
  | { type: 'random_reply'; choices: string[] }
  | { type: 'send_message'; channelId: string; content: string }
  | { type: 'dm'; content: string }
  | { type: 'add_role'; roleId: string }
  | { type: 'remove_role'; roleId: string };

export interface CustomCommand {
  id: string; name: string; description: string; kind: 'actions' | 'script';
  options: CmdOption[]; actions: CmdAction[]; script: string | null;
  allowedRoleIds: string[]; cooldownSeconds: number; ephemeral: boolean; enabled: boolean;
  useCount: number; lastUsedAt: string | null; lastError: string | null;
}

export const OPTION_TYPES: [OptionType, string][] = [['string', 'Texte'], ['integer', 'Nombre entier'], ['number', 'Nombre décimal'], ['boolean', 'Oui / non'], ['user', 'Membre'], ['channel', 'Salon'], ['role', 'Rôle']];

export const ACTION_LABELS: Record<CmdAction['type'], string> = {
  reply: 'Répondre', random_reply: 'Répondre au hasard', send_message: 'Écrire dans un salon', dm: 'Envoyer un message privé', add_role: 'Donner un rôle', remove_role: 'Retirer un rôle',
};

export const EMPTY_ACTION: Record<CmdAction['type'], CmdAction> = {
  reply: { type: 'reply', content: '' },
  random_reply: { type: 'random_reply', choices: ['', ''] },
  send_message: { type: 'send_message', channelId: '', content: '' },
  dm: { type: 'dm', content: '' },
  add_role: { type: 'add_role', roleId: '' },
  remove_role: { type: 'remove_role', roleId: '' },
};

export const SCRIPT_TEMPLATE = `// Exemple : /de [faces]
const faces = Number(ctx.options.faces ?? 6);
const result = 1 + Math.floor(Math.random() * faces);
await reply(\`🎲 \${ctx.user.displayName} a lancé un d\${faces} : **\${result}**\`);
`;
