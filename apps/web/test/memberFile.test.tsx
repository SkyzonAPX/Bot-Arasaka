// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EMPTY_FILTER, filterToParams, MemberSearchBar } from '../src/components/MemberSearchBar';
import { Timeline } from '../src/components/Timeline';
import { TimelineFilters, EMPTY_TIMELINE } from '../src/components/TimelineFilters';
import type { TimelineItem } from '../src/lib/types';

vi.mock('../src/lib/api', () => ({ apiFetch: vi.fn() }));

const item = (over: Partial<TimelineItem>): TimelineItem => ({ id: 'i', at: '2026-03-02T10:00:00.000Z', category: 'message', type: 'x', title: 'Titre', actorId: null, origin: 'discord', data: {}, ...over });

describe('Timeline', () => {
  it('regroupe les évènements par jour', () => {
    render(<Timeline view="list" items={[item({ id: 'a', title: 'A' }), item({ id: 'b', title: 'B', at: '2026-03-01T10:00:00.000Z' })]} />);
    expect(screen.getAllByRole('heading', { level: 3 }).length).toBe(2);
  });
  it('lie une sanction à son cas', () => {
    render(<Timeline view="list" items={[item({ category: 'sanction', title: 'Avertissement', caseNumber: 12 })]} />);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/moderation?case=12');
  });
  it('explique l’absence de données par la date de début d’observation', () => {
    render(<Timeline view="list" items={[]} observedSince="2026-01-05T00:00:00.000Z" />);
    expect(screen.getByText(/observe ce membre que depuis le/i)).toBeTruthy();
  });
});

describe('TimelineFilters', () => {
  it('filtre par catégorie et ne propose que les catégories autorisées', async () => {
    const onChange = vi.fn();
    render(<TimelineFilters value={EMPTY_TIMELINE} onChange={onChange} allowed={['message', 'voice']} />);
    expect(screen.queryByRole('button', { name: /Sanctions/ })).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: /Vocal/ }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ categories: ['voice'] }));
  });
});

describe('MemberSearchBar', () => {
  it('convertit les filtres en paramètres d’URL', () => {
    const p = filterToParams({ ...EMPTY_FILTER, query: 'bob', minSanctions: '2', hasNote: true, sort: 'name' });
    expect(p.get('query')).toBe('bob');
    expect(p.get('minSanctions')).toBe('2');
    expect(p.get('hasNote')).toBe('true');
    expect(p.get('sort')).toBe('name');
    expect(p.has('tag')).toBe(false);
  });
  it('masque les filtres sans permission', async () => {
    render(<MemberSearchBar value={EMPTY_FILTER} onChange={vi.fn()} roles={[]} can={() => false} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /Filtres avancés/ }));
    expect(screen.queryByText(/Messages observés/)).toBeNull();
    expect(screen.queryByText(/Avec note interne/)).toBeNull();
  });
});
