import { describe, expect, it } from 'vitest';
import { loadEnv } from '../src/env';
import { createLogger } from '../src/logger';

const valid = {
  DISCORD_TOKEN: 'tok-secret-value',
  DISCORD_CLIENT_ID: '1',
  DISCORD_CLIENT_SECRET: 'cs-secret-value',
  DISCORD_GUILD_ID: '2',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  SESSION_SECRET: 'x'.repeat(32),
  PUBLIC_URL: 'https://admin.example.com',
};

describe('loadEnv', () => {
  it('lève en nommant la variable manquante sans afficher de valeur', () => {
    const rest: Record<string, string | undefined> = { ...valid };
    delete rest.DISCORD_TOKEN;
    let message = '';
    try {
      loadEnv(rest);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('DISCORD_TOKEN');
    expect(message).not.toContain('cs-secret-value');
    expect(message).not.toContain(valid.SESSION_SECRET);
  });

  it('refuse un SESSION_SECRET de moins de 32 caractères', () => {
    expect(() => loadEnv({ ...valid, SESSION_SECRET: 'court' })).toThrow(/SESSION_SECRET/);
  });

  it('découpe OWNER_DISCORD_IDS', () => {
    expect(loadEnv({ ...valid, OWNER_DISCORD_IDS: '1, 2' }).OWNER_DISCORD_IDS).toEqual(['1', '2']);
  });

  it('applique les valeurs par défaut', () => {
    const env = loadEnv(valid);
    expect(env.OWNER_DISCORD_IDS).toEqual([]);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.ENABLE_PRESENCE_INTENT).toBe(false);
  });

  it('lit ENABLE_PRESENCE_INTENT=true', () => {
    expect(loadEnv({ ...valid, ENABLE_PRESENCE_INTENT: 'true' }).ENABLE_PRESENCE_INTENT).toBe(true);
  });
});

describe('createLogger', () => {
  it('ne journalise jamais un token', () => {
    const lines: string[] = [];
    const logger = createLogger('info', { write: (l: string) => void lines.push(l) });
    logger.info({ token: 'abc', nested: { clientSecret: 'def', authorization: 'Bearer z' } }, 'x');
    const out = lines.join('');
    expect(out).toContain('[Redacted]');
    expect(out).not.toContain('abc');
    expect(out).not.toContain('def');
    expect(out).not.toContain('Bearer z');
  });
});
