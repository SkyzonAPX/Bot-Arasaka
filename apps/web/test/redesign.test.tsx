// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DiffView, diffValues } from '../src/components/DiffView';
import { CATEGORY_META } from '../src/components/TimelineFilters';
import { actionLabel } from '../src/lib/auditLabels';
import { groupedNav, isActive } from '../src/lib/nav';

describe('diffValues', () => {
  it('distingue ajouté, retiré, modifié et inchangé', () => {
    const rows = diffValues({ a: 1, b: 2, c: 3 }, { a: 1, b: 5, d: 4 });
    const kind = Object.fromEntries(rows.map((r) => [r.key, r.kind]));
    expect(kind).toEqual({ a: 'same', b: 'changed', c: 'removed', d: 'added' });
  });
  it('compare des valeurs simples', () => {
    expect(diffValues('x', 'y')[0]?.kind).toBe('changed');
    expect(diffValues(null, 'y')[0]?.kind).toBe('added');
    expect(diffValues(undefined, undefined)[0]?.kind).toBe('same');
  });
  it('affiche anciennes et nouvelles valeurs et replie les champs inchangés', () => {
    render(<DiffView oldValue={{ level: 'normal', same: 1 }} newValue={{ level: 'lockdown', same: 1 }} />);
    expect(screen.getByText('normal')).toBeTruthy();
    expect(screen.getByText('lockdown')).toBeTruthy();
    expect(screen.getByText(/1 champ inchangé/)).toBeTruthy();
  });
});

describe('navigation groupée', () => {
  it('regroupe les entrées visibles et respecte les permissions', () => {
    const all = groupedNav(() => true);
    expect(all.map((g) => g.group)).toEqual(['', 'Communauté', 'Sécurité et suivi', 'Serveur', 'Administration']);
    const limited = groupedNav((p) => p === 'audit.read');
    expect(limited.flatMap((g) => g.items.map((i) => i.href))).toEqual(['/', '/audit']);
  });
  it('détecte la page active, y compris les sous-pages', () => {
    expect(isActive('/members', '/members/123')).toBe(true);
    expect(isActive('/', '/members')).toBe(false);
    expect(isActive('/audit', '/auditor')).toBe(false);
  });
  it('les raccourcis « g » sont uniques', async () => {
    const { NAV } = await import('../src/lib/nav');
    const keys = NAV.map((n) => n.shortcut).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('libellés', () => {
  it('traduit les actions connues et garde le code des inconnues', () => {
    expect(actionLabel('moderation.warn')).toBe('Avertissement');
    expect(actionLabel('truc.inconnu')).toBe('truc.inconnu');
  });
  it('les catégories de chronologie utilisent des icônes Lucide, pas des emojis', () => {
    for (const meta of Object.values(CATEGORY_META)) expect(typeof meta.icon).not.toBe('string');
  });
});
