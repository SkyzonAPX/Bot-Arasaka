import { describe, expect, it } from 'vitest';
import { matchPresets } from '../../src/discord/events/autocomplete';

describe('autocomplétion des motifs prédéfinis', () => {
  const presets = ['Spam de liens', 'Insultes', 'Publicité non autorisée', 'Spam vocal'];
  it('filtre sans tenir compte de la casse', () => {
    expect(matchPresets(presets, 'SPAM').map((c) => c.value)).toEqual(['Spam de liens', 'Spam vocal']);
  });
  it('renvoie tout sans saisie, limité à 25 propositions de 100 caractères', () => {
    expect(matchPresets(presets, '')).toHaveLength(4);
    const many = Array.from({ length: 40 }, (_, i) => `motif ${i} ${'x'.repeat(120)}`);
    const res = matchPresets(many, 'motif');
    expect(res).toHaveLength(25);
    expect(res[0]!.name.length).toBe(100);
  });
  it('aucun résultat si rien ne correspond', () => {
    expect(matchPresets(presets, 'zzz')).toEqual([]);
  });
});
