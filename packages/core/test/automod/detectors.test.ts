import { describe, expect, it } from 'vitest';
import { runDetector, type MessageSample } from '../../src/automod/detectors';
import { compileUserRegex, safeRegexTest } from '../../src/automod/safeRegex';
import { ValidationError } from '../../src/errors';

const T0 = Date.parse('2026-03-01T12:00:00Z');
let n = 0;
const msg = (over: Partial<MessageSample> = {}): MessageSample => ({ id: `m${++n}`, authorId: 'u', channelId: 'c', content: 'salut', at: T0, mentionCount: 0, ...over });

describe('détecteurs', () => {
  it('spam', () => {
    const history = Array.from({ length: 6 }, (_, i) => msg({ at: T0 - i * 500 }));
    expect(runDetector('spam', msg(), history, { maxMessages: 6, windowSec: 8 })?.type).toBe('spam');
    expect(runDetector('spam', msg(), history.slice(0, 3), { maxMessages: 6, windowSec: 8 })).toBeNull();
    expect(runDetector('spam', msg(), history.map((h) => ({ ...h, at: T0 - 60_000 })), { maxMessages: 6, windowSec: 8 })).toBeNull();
    expect(runDetector('spam', msg(), history.map((h) => ({ ...h, authorId: 'autre' })), { maxMessages: 6, windowSec: 8 })).toBeNull();
  });

  it('repeat (insensible à la casse et aux accents)', () => {
    const h = [msg({ content: 'Épique', at: T0 - 1000 }), msg({ content: 'epique', at: T0 - 500 })];
    expect(runDetector('repeat', msg({ content: 'ÉPIQUE' }), h, { maxDuplicates: 3, windowSec: 60 })?.type).toBe('repeat');
    expect(runDetector('repeat', msg({ content: 'autre' }), h, { maxDuplicates: 3, windowSec: 60 })).toBeNull();
  });

  it('mentions', () => {
    expect(runDetector('mentions', msg({ mentionCount: 9 }), [], { maxMentions: 5 })).not.toBeNull();
    expect(runDetector('mentions', msg({ mentionCount: 5 }), [], { maxMentions: 5 })).toBeNull();
  });

  it('links avec liste blanche et sous-domaines', () => {
    const cfg = { allowDomains: ['youtube.com'] };
    expect(runDetector('links', msg({ content: 'voir https://evil.example/x' }), [], cfg)).not.toBeNull();
    expect(runDetector('links', msg({ content: 'https://www.youtube.com/watch?v=1' }), [], cfg)).toBeNull();
    expect(runDetector('links', msg({ content: 'https://notyoutube.com' }), [], cfg)).not.toBeNull();
    expect(runDetector('links', msg({ content: 'pas de lien ici' }), [], cfg)).toBeNull();
  });

  it('invites', () => {
    expect(runDetector('invites', msg({ content: 'rejoins discord.gg/abc123' }), [], { allowCodes: [] })).not.toBeNull();
    expect(runDetector('invites', msg({ content: 'rejoins discord.gg/abc123' }), [], { allowCodes: ['abc123'] })).toBeNull();
    expect(runDetector('invites', msg({ content: 'rien' }), [], { allowCodes: [] })).toBeNull();
  });

  it('blacklist contourne accents et majuscules, respecte les mots entiers', () => {
    const cfg = { words: ['élève'], regex: [] };
    expect(runDetector('blacklist', msg({ content: 'Quel ELEVE !' }), [], cfg)).not.toBeNull();
    expect(runDetector('blacklist', msg({ content: 'les élèves' }), [], cfg)).toBeNull();
    expect(runDetector('blacklist', msg({ content: 'él\u200Bève' }), [], cfg)).not.toBeNull();
  });

  it('blacklist par regex utilisateur', () => {
    expect(runDetector('blacklist', msg({ content: 'achetez maintenant' }), [], { words: [], regex: ['achet(ez|er)'] })).not.toBeNull();
  });

  it('flood, length, charRepeat, newAccount', () => {
    expect(runDetector('flood', msg({ content: 'a\n'.repeat(20) }), [], { maxLines: 15 })).not.toBeNull();
    expect(runDetector('flood', msg({ content: 'a\nb' }), [], { maxLines: 15 })).toBeNull();
    expect(runDetector('length', msg({ content: 'x'.repeat(2000) }), [], { maxLength: 1500 })).not.toBeNull();
    expect(runDetector('length', msg({ content: 'court' }), [], { maxLength: 1500 })).toBeNull();
    expect(runDetector('charRepeat', msg({ content: 'heeeeeeeeeeeeeello' }), [], { maxRun: 12 })).not.toBeNull();
    expect(runDetector('charRepeat', msg({ content: 'hello' }), [], { maxRun: 12 })).toBeNull();
    expect(runDetector('newAccount', msg({ accountCreatedAt: T0 - 86_400_000 }), [], { minAgeDays: 3 })).not.toBeNull();
    expect(runDetector('newAccount', msg({ accountCreatedAt: T0 - 30 * 86_400_000 }), [], { minAgeDays: 3 })).toBeNull();
    expect(runDetector('newAccount', msg(), [], { minAgeDays: 3 })).toBeNull();
  });
});

describe('expressions régulières utilisateur', () => {
  it('un motif catastrophique est rejeté à l’enregistrement', () => {
    expect(() => compileUserRegex('(a+)+$')).toThrow(ValidationError);
    expect(() => compileUserRegex('(a|aa)+$')).toThrow(ValidationError);
    expect(() => compileUserRegex('(')).toThrow(ValidationError);
    expect(() => compileUserRegex('x'.repeat(101))).toThrow(ValidationError);
    expect(compileUserRegex('achet(ez|er)').test('Achetez')).toBe(true);
  });

  it('l’exécution est bornée dans le temps', () => {
    const evil = /^(a+)+$/;
    const start = Date.now();
    expect(safeRegexTest(evil, `${'a'.repeat(40)}!`)).toBeNull();
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
