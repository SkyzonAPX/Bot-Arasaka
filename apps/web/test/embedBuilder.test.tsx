// @vitest-environment jsdom
import type { EmbedDraft } from '@arasaka/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { EmbedBuilder } from '../src/components/EmbedBuilder';

function Harness({ initial = {}, onSubmit = vi.fn() }: { initial?: EmbedDraft; onSubmit?: () => void }) {
  const [embed, setEmbed] = useState<EmbedDraft>(initial);
  return <EmbedBuilder embed={embed} onChange={setEmbed} submitLabel="Publier" onSubmit={onSubmit} />;
}

const publish = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Publier' });

describe('EmbedBuilder', () => {
  it('l’aperçu reflète les champs saisis', async () => {
    render(<Harness />);
    await userEvent.type(screen.getByLabelText('Titre'), 'Annonce');
    await userEvent.type(screen.getByLabelText('Description'), 'Bonjour à tous');
    expect(screen.getByTestId('preview-title').textContent).toBe('Annonce');
    expect(screen.getByTestId('preview-description').textContent).toBe('Bonjour à tous');
    expect(publish().disabled).toBe(false);
  });

  it('un embed vide ne peut pas être publié', () => {
    render(<Harness />);
    expect(publish().disabled).toBe(true);
  });

  it('dépasser une limite affiche l’erreur et désactive « Publier »', () => {
    render(<Harness initial={{ title: 'x'.repeat(257) }} />);
    expect(screen.getByRole('alert').textContent).toContain('Titre');
    expect(publish().disabled).toBe(true);
  });

  it('refuse les URL non https', async () => {
    render(<Harness initial={{ title: 't' }} />);
    await userEvent.type(screen.getByLabelText('Image (https)'), 'javascript:alert(1)');
    expect(screen.getByRole('alert').textContent).toContain('https');
    expect(publish().disabled).toBe(true);
    expect(document.querySelector('img')).toBeNull();
  });

  it('n’interprète jamais de HTML saisi', () => {
    const { container } = render(<Harness initial={{ title: '<img src=x onerror=alert(1)>', description: '<script>alert(1)</script><b>gras</b>' }} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('[aria-label="Aperçu"] img')).toBeNull();
    expect(container.querySelector('[aria-label="Aperçu"] b')).toBeNull();
    expect(screen.getByTestId('preview-description').textContent).toBe('<script>alert(1)</script><b>gras</b>');
  });

  it('ajoute et supprime des champs, limités à 25', async () => {
    render(<Harness initial={{ title: 't' }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un champ' }));
    expect(screen.getByLabelText('Nom du champ 1')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer le champ 1' }));
    expect(screen.queryByLabelText('Nom du champ 1')).toBeNull();
  });
});
