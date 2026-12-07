// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AccessRoleSelect } from '../src/components/AccessRoleSelect';
import { ConfirmDialog } from '../src/components/ConfirmDialog';
import userEvent from '@testing-library/user-event';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const labels = () => screen.getAllByRole('option').map((o) => o.textContent);

describe('AccessRoleSelect', () => {
  it('un Administrateur ne voit pas Super Administrateur ni Administrateur', () => {
    render(<AccessRoleSelect myRole="ADMIN" value="READER" onChange={vi.fn()} />);
    expect(labels()).not.toContain('Super Administrateur');
    expect(labels()).not.toContain('Administrateur');
    expect(labels()).toContain('Modérateur');
  });

  it('un Super Administrateur peut attribuer Administrateur mais pas Super Administrateur', () => {
    render(<AccessRoleSelect myRole="SUPER_ADMIN" value="ADMIN" onChange={vi.fn()} />);
    expect(labels()).toContain('Administrateur');
    expect(labels()).not.toContain('Super Administrateur');
  });

  it('un Modérateur ne peut attribuer que Support et Lecteur', () => {
    render(<AccessRoleSelect myRole="MODERATOR" value="READER" onChange={vi.fn()} />);
    expect(labels()).toEqual(['Support', 'Lecteur']);
  });
});

describe('retrait d’un accès', () => {
  it('exige la saisie de l’identifiant avant de confirmer', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<ConfirmDialog open onOpenChange={vi.fn()} title="Retirer" description="d" confirmLabel="Retirer l’accès" requireText="12345" onConfirm={onConfirm} />);
    const button = screen.getByRole('button', { name: 'Retirer l’accès' });
    expect(button).toHaveProperty('disabled', true);
    await user.type(screen.getByLabelText(/Saisissez/), '12345');
    expect(button).toHaveProperty('disabled', false);
    await user.click(button);
    expect(onConfirm).toHaveBeenCalled();
  });
});
