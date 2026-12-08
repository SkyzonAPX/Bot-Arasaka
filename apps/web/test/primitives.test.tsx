// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Hash } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataTable } from '../src/components/DataTable';
import { Segmented } from '../src/components/ui/segmented';
import { Switch } from '../src/components/ui/switch';

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const rows = [{ id: '1', name: 'Alpha', note: 'secret' }];
const columns = [
  { key: 'name', header: 'Nom', cell: (r: (typeof rows)[number]) => r.name },
  { key: 'note', header: 'Note', defaultHidden: true, cell: (r: (typeof rows)[number]) => r.note },
];

describe('Switch', () => {
  it('expose role=switch et bascule au clic', () => {
    const onChange = vi.fn();
    render(<Switch label="Module" checked={false} onChange={onChange} />);
    const sw = screen.getByRole('switch', { name: 'Module' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('Segmented', () => {
  it('marque l’option active et notifie le changement', () => {
    const onChange = vi.fn();
    render(<Segmented label="Statut" value="a" onChange={onChange} options={[['a', 'Un'], ['b', 'Deux']]} />);
    expect(screen.getByRole('button', { name: 'Un' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Deux' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});

describe('DataTable', () => {
  it('masque les colonnes defaultHidden et les réaffiche via le menu', async () => {
    render(<DataTable rows={rows} rowKey={(r) => r.id} columns={columns} storageKey="t" empty={{ icon: Hash, title: 'Vide' }} />);
    expect(screen.queryByText('secret')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /colonnes/i }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Note' }));
    expect(screen.getByText('secret')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('arasaka.columns.t') ?? '[]')).not.toContain('note');
  });

  it('mémorise la densité compacte', async () => {
    render(<DataTable rows={rows} rowKey={(r) => r.id} columns={columns} storageKey="d" empty={{ icon: Hash, title: 'Vide' }} />);
    await userEvent.click(screen.getByRole('button', { name: /colonnes/i }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Lignes compactes' }));
    expect(localStorage.getItem('arasaka.table-compact')).toBe('1');
  });

  it('affiche l’état vide et le résumé', () => {
    const { rerender } = render(<DataTable rows={[]} rowKey={(r: { id: string }) => r.id} columns={[]} empty={{ icon: Hash, title: 'Vide' }} />);
    expect(screen.getByText('Vide')).toBeTruthy();
    rerender(<DataTable rows={rows} rowKey={(r) => r.id} columns={columns} summary="1 ligne" empty={{ icon: Hash, title: 'Vide' }} />);
    expect(screen.getByText('1 ligne')).toBeTruthy();
  });
});
