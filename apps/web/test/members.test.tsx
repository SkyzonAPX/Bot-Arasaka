// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BulkBar } from '../src/components/BulkBar';
import { MemberActions } from '../src/components/MemberActions';
import { SanctionTable } from '../src/components/SanctionTable';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('../src/lib/api', () => ({ apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../src/lib/identities', () => ({ useIdentities: () => ({}) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const base = { userId: 'u1', present: true, banned: false, timedOut: false, onDone: vi.fn() };

describe('MemberActions', () => {
  it('n’affiche pas « Bannir » sans la permission', () => {
    render(<MemberActions {...base} can={(p) => p === 'member.warn'} />);
    expect(screen.getByRole('button', { name: 'Avertir' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bannir' })).toBeNull();
  });

  it('affiche « Bannir » avec la permission', () => {
    render(<MemberActions {...base} can={() => true} />);
    expect(screen.getByRole('button', { name: 'Bannir' })).toBeTruthy();
  });

  it('indique l’absence d’action possible', () => {
    render(<MemberActions {...base} can={() => false} />);
    expect(screen.getByText(/Aucune action disponible/)).toBeTruthy();
  });
});

describe('BulkBar', () => {
  it('reste masquée sans sélection', () => {
    const { container } = render(<BulkBar selected={[]} can={() => true} onClear={vi.fn()} onDone={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('exige un motif puis une confirmation avant d’exécuter', async () => {
    apiFetch.mockImplementation((url: string) =>
      Promise.resolve(
        url.endsWith('prepare')
          ? { token: 't0k3n', preview: [{ targetId: 'a', username: 'a', allowed: true }, { targetId: 'b', username: 'b', allowed: false, problem: 'rang' }] }
          : { succeeded: 1, failed: 0, results: [] },
      ),
    );
    const user = userEvent.setup();
    render(<BulkBar selected={['a', 'b']} can={() => true} onClear={vi.fn()} onDone={vi.fn()} />);
    const warn = screen.getByRole('button', { name: 'Avertir' });
    expect(warn).toHaveProperty('disabled', true);
    await user.type(screen.getByLabelText('Motif'), 'raid');
    await user.click(warn);
    await screen.findByText(/1 membre\(s\) seront touchés ; 1 refusé/);
    expect(apiFetch.mock.calls.filter((c) => String(c[0]).endsWith('execute'))).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Exécuter' }));
    await waitFor(() => expect(apiFetch.mock.calls.some((c) => String(c[0]).endsWith('execute'))).toBe(true));
  });
});

describe('SanctionTable', () => {
  it('affiche l’état vide', () => {
    render(<SanctionTable rows={[]} canRevert={false} onRevert={vi.fn()} />);
    expect(screen.getByText('Aucune sanction')).toBeTruthy();
  });

  it('masque « Annuler » sans permission', () => {
    const row = { id: 's', caseNumber: 3, type: 'WARN', status: 'ACTIVE', targetId: 'u', moderatorId: 'm', reason: 'x', source: 'dashboard', expiresAt: null, createdAt: '2026-01-01T00:00:00Z' };
    const { rerender } = render(<SanctionTable rows={[row]} canRevert={false} onRevert={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Annuler' })).toBeNull();
    rerender(<SanctionTable rows={[row]} canRevert onRevert={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeTruthy();
  });
});
