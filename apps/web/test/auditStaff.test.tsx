// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AutomationsSection, type AutomationsConfigDto } from '../src/components/AutomationsSection';
import { auditParams } from '../src/components/AuditList';
import { visibleNav } from '../src/lib/nav';

vi.mock('../src/lib/api', () => ({ apiFetch: vi.fn().mockResolvedValue({ items: [] }) }));

const rule = { enabled: false, simulate: true, params: {} };
const config: AutomationsConfigDto = { enabled: true, alertChannelId: null, rules: { spamAlert: { ...rule, params: { messages: 15, windowSeconds: 10 } }, firstSanctionCase: rule }, custom: [], weeklyReport: { enabled: false, channelId: null, weekday: 1, hourUtc: 8 } };

describe('navigation', () => {
  it('masque Audit et Staff sans permission', () => {
    const labels = (can: (p: string) => boolean) => visibleNav(can).map((n) => n.href);
    expect(labels(() => false)).not.toContain('/audit');
    expect(labels((p) => p === 'audit.read')).toContain('/audit');
    expect(labels((p) => p === 'audit.read')).not.toContain('/staff');
    expect(labels((p) => p === 'staff.stats')).toContain('/staff');
  });
});

describe('auditParams', () => {
  it('ignore les champs vides et borne les dates', () => {
    const p = auditParams({ q: ' ', action: 'member.warn', from: '2026-03-01', to: '2026-03-02' });
    expect(p.has('q')).toBe(false);
    expect(p.get('action')).toBe('member.warn');
    expect(p.get('from')).toBeTruthy();
    expect(new Date(p.get('to')!).getTime()).toBeGreaterThan(new Date(p.get('from')!).getTime());
  });
});

describe('AutomationsSection', () => {
  it('démarre en simulation et envoie la configuration modifiée', async () => {
    const onSave = vi.fn<(b: AutomationsConfigDto) => Promise<void>>().mockResolvedValue(undefined);
    render(<AutomationsSection config={config} channels={[]} canWrite busy={false} onSave={onSave} />);
    const sim = screen.getByLabelText<HTMLInputElement>('Simulation Alerte rafale de messages');
    expect(sim.checked).toBe(true);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText('Activer Alerte rafale de messages'));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(onSave.mock.calls[0]![0].rules.spamAlert).toMatchObject({ enabled: true, simulate: true });
  });
  it('le constructeur ajoute une règle personnalisée en simulation et l’envoie', async () => {
    const onSave = vi.fn<(b: AutomationsConfigDto) => Promise<void>>().mockResolvedValue(undefined);
    render(<AutomationsSection config={config} channels={[]} canWrite busy={false} onSave={onSave} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Ajouter une règle/ }));
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const saved = onSave.mock.calls[0]![0].custom;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ enabled: false, simulate: true, sanctionTypes: ['WARN'], action: 'alert' });
    expect(saved[0]!.id).toMatch(/^[a-z0-9]{6,24}$/);
  });
  it('est en lecture seule sans permission', () => {
    render(<AutomationsSection config={config} channels={[]} canWrite={false} busy={false} onSave={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>('Activer Alerte rafale de messages').disabled).toBe(true);
  });
});
