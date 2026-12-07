import { AUTOMOD_CONFIG_SCHEMAS, type AutomodRuleType } from '@arasaka/shared';
import type { z } from 'zod';
import { compileUserRegex, safeRegexTest } from './safeRegex';

export interface MessageSample {
  id: string;
  authorId: string;
  channelId: string;
  content: string;
  /** Horodatage en millisecondes. */
  at: number;
  mentionCount: number;
  accountCreatedAt?: number | undefined;
}

export interface Hit {
  type: AutomodRuleType;
  reason: string;
}

type Cfg<T extends AutomodRuleType> = z.infer<(typeof AUTOMOD_CONFIG_SCHEMAS)[T]>;
type Detector<T extends AutomodRuleType> = (msg: MessageSample, history: readonly MessageSample[], rule: Cfg<T>) => Hit | null;

/** Minuscules, sans accents, sans caractères de largeur nulle : « ÉpIthète » ≈ « epithete ». */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase();
}

const sameAuthor = (msg: MessageSample, history: readonly MessageSample[]) => history.filter((h) => h.authorId === msg.authorId && h.id !== msg.id);

export const detectSpam: Detector<'spam'> = (msg, history, rule) => {
  const recent = sameAuthor(msg, history).filter((h) => msg.at - h.at <= rule.windowSec * 1000);
  return recent.length + 1 > rule.maxMessages ? { type: 'spam', reason: `${recent.length + 1} messages en ${rule.windowSec} s` } : null;
};

export const detectRepeat: Detector<'repeat'> = (msg, history, rule) => {
  const text = normalize(msg.content).trim();
  if (!text) return null;
  const same = sameAuthor(msg, history).filter((h) => msg.at - h.at <= rule.windowSec * 1000 && normalize(h.content).trim() === text);
  return same.length + 1 >= rule.maxDuplicates ? { type: 'repeat', reason: `Message répété ${same.length + 1} fois` } : null;
};

export const detectMentions: Detector<'mentions'> = (msg, _h, rule) =>
  msg.mentionCount > rule.maxMentions ? { type: 'mentions', reason: `${msg.mentionCount} mentions` } : null;

const URL_RE = /\b(?:https?:\/\/|www\.)([a-z0-9.-]+\.[a-z]{2,})(?:[/:?#]\S*)?/gi;

export const detectLinks: Detector<'links'> = (msg, _h, rule) => {
  const allowed = rule.allowDomains.map((d) => d.toLowerCase());
  for (const m of msg.content.matchAll(URL_RE)) {
    const host = (m[1] ?? '').toLowerCase();
    if (!allowed.some((d) => host === d || host.endsWith(`.${d}`))) return { type: 'links', reason: `Lien non autorisé : ${host}` };
  }
  return null;
};

const INVITE_RE = /(?:discord(?:app)?\.com\/invite|discord\.gg|discord\.me|dsc\.gg)\/([a-z0-9-]+)/gi;

export const detectInvites: Detector<'invites'> = (msg, _h, rule) => {
  const allowed = rule.allowCodes.map((c) => c.toLowerCase());
  for (const m of msg.content.matchAll(INVITE_RE)) {
    const code = (m[1] ?? '').toLowerCase();
    if (!allowed.includes(code)) return { type: 'invites', reason: `Invitation Discord : ${code}` };
  }
  return null;
};

export const detectBlacklist: Detector<'blacklist'> = (msg, _h, rule) => {
  const text = normalize(msg.content);
  for (const word of rule.words) {
    const w = normalize(word).trim();
    if (w && new RegExp(`(?:^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^\\p{L}\\p{N}])`, 'u').test(text)) {
      return { type: 'blacklist', reason: 'Mot interdit' };
    }
  }
  for (const pattern of rule.regex) {
    if (safeRegexTest(compileUserRegex(pattern), msg.content)) return { type: 'blacklist', reason: 'Expression interdite' };
  }
  return null;
};

export const detectFlood: Detector<'flood'> = (msg, _h, rule) => {
  const lines = msg.content.split('\n').length;
  return lines > rule.maxLines ? { type: 'flood', reason: `${lines} lignes` } : null;
};

export const detectLength: Detector<'length'> = (msg, _h, rule) =>
  msg.content.length > rule.maxLength ? { type: 'length', reason: `${msg.content.length} caractères` } : null;

export const detectCharRepeat: Detector<'charRepeat'> = (msg, _h, rule) => {
  const m = /(\S)\1+/gu;
  for (const run of msg.content.matchAll(m)) {
    if (run[0].length > rule.maxRun) return { type: 'charRepeat', reason: `Caractère répété ${run[0].length} fois` };
  }
  return null;
};

export const detectNewAccount: Detector<'newAccount'> = (msg, _h, rule) => {
  if (msg.accountCreatedAt === undefined) return null;
  const ageDays = (msg.at - msg.accountCreatedAt) / 86_400_000;
  return ageDays < rule.minAgeDays ? { type: 'newAccount', reason: `Compte créé il y a ${Math.floor(ageDays)} jour(s)` } : null;
};

export const DETECTORS: { [T in AutomodRuleType]: Detector<T> } = {
  spam: detectSpam,
  repeat: detectRepeat,
  mentions: detectMentions,
  links: detectLinks,
  invites: detectInvites,
  blacklist: detectBlacklist,
  flood: detectFlood,
  length: detectLength,
  charRepeat: detectCharRepeat,
  newAccount: detectNewAccount,
};

export function runDetector(type: AutomodRuleType, msg: MessageSample, history: readonly MessageSample[], rawConfig: unknown): Hit | null {
  const config = AUTOMOD_CONFIG_SCHEMAS[type].parse(rawConfig ?? {});
  return (DETECTORS[type] as Detector<typeof type>)(msg, history, config);
}
