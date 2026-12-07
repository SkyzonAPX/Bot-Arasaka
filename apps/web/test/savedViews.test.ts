import { describe, expect, it } from 'vitest';
import { loadViews, saveViews, upsertView } from '@/lib/savedViews';

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};

describe('vues enregistrées', () => {
  it('ajoute, remplace sans tenir compte de la casse et ignore les noms vides', () => {
    let views = upsertView([], 'Récents', { q: 'a' });
    views = upsertView(views, 'récents', { q: 'b' });
    views = upsertView(views, '   ', { q: 'c' });
    expect(views).toHaveLength(1);
    expect(views[0]?.value).toEqual({ q: 'b' });
  });
  it('persiste par utilisateur et page, et tolère un contenu corrompu', () => {
    const st = memory();
    saveViews('audit', 'u1', upsertView([], 'X', { q: '1' }), st);
    expect(loadViews('audit', 'u1', st)).toHaveLength(1);
    expect(loadViews('audit', 'u2', st)).toEqual([]);
    st.setItem('arasaka:views:u3:audit', '{pas du json');
    expect(loadViews('audit', 'u3', st)).toEqual([]);
  });
  it('limite à 20 vues', () => {
    let views: ReturnType<typeof upsertView<number>> = [];
    for (let i = 0; i < 25; i++) views = upsertView(views, `v${i}`, i);
    expect(views).toHaveLength(20);
  });
});
