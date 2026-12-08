import { BUILTIN_COMMAND_NAMES } from '@arasaka/shared';
import { describe, expect, it } from 'vitest';
import { buildRegistry } from '../../src/discord/commands';
import { customCommandsPayload } from '../../src/discord/customCommands';

describe('commandes personnalisées côté Discord', () => {
  it('la liste des noms réservés couvre exactement les commandes intégrées', () => {
    const names = buildRegistry().payload().map((c) => c.name).sort();
    expect([...BUILTIN_COMMAND_NAMES].sort()).toEqual(names);
  });

  it('construit le JSON Discord avec les options typées', () => {
    const [json] = customCommandsPayload([
      { name: 'salut', description: 'Dit bonjour', options: [{ name: 'cible', description: 'qui', type: 'user', required: true }, { name: 'texte', description: 'quoi', type: 'string', required: false }] },
    ]);
    expect(json?.name).toBe('salut');
    const options = (json as { options?: { name: string; type: number; required?: boolean }[] }).options ?? [];
    expect(options.map((o) => [o.name, o.type, o.required])).toEqual([['cible', 6, true], ['texte', 3, false]]);
  });
});
