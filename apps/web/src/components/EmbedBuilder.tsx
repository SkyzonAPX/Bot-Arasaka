'use client';

import { EMBED_LIMITS, embedProblems, type EmbedDraft } from '@arasaka/shared';
import { useMemo } from 'react';
import { EmbedPreview } from '@/components/EmbedPreview';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface EmbedBuilderProps {
  embed: EmbedDraft;
  onChange: (embed: EmbedDraft) => void;
  content?: string;
  onContentChange?: (content: string) => void;
  /** Étiquette du bouton principal ; absent : pas de bouton (l'appelant gère l'action). */
  submitLabel?: string;
  onSubmit?: () => void;
  busy?: boolean;
}

const field = 'text-xs text-muted';

export function EmbedBuilder({ embed, onChange, content = '', onContentChange, submitLabel, onSubmit, busy }: EmbedBuilderProps) {
  const problems = useMemo(() => embedProblems(embed), [embed]);
  const set = (patch: Partial<EmbedDraft>) => onChange({ ...embed, ...patch });
  const fields = embed.fields ?? [];
  const colorHex = `#${(embed.color ?? 0xc8102e).toString(16).padStart(6, '0')}`;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-3">
        {onContentChange && (
          <label className={field}>Texte du message
            <textarea className="mt-1 w-full rounded-md border border-line bg-surface p-2 text-sm text-fg" rows={2} maxLength={EMBED_LIMITS.content} value={content} onChange={(e) => onContentChange(e.target.value)} />
          </label>
        )}
        <label className={field}>Titre<Input value={embed.title ?? ''} onChange={(e) => set({ title: e.target.value })} /></label>
        <label className={field}>Description
          <textarea className="mt-1 w-full rounded-md border border-line bg-surface p-2 text-sm text-fg" rows={5} value={embed.description ?? ''} onChange={(e) => set({ description: e.target.value })} />
        </label>
        <div className="flex gap-3">
          <label className={field}>Couleur<input type="color" className="mt-1 block h-9 w-14 rounded border border-line bg-surface" value={colorHex} onChange={(e) => set({ color: parseInt(e.target.value.slice(1), 16) })} /></label>
          <label className={`${field} flex-1`}>Lien du titre (https)<Input value={embed.url ?? ''} onChange={(e) => set({ url: e.target.value })} /></label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={field}>Image (https)<Input value={embed.image?.url ?? ''} onChange={(e) => set({ image: e.target.value ? { url: e.target.value } : undefined })} /></label>
          <label className={field}>Miniature (https)<Input value={embed.thumbnail?.url ?? ''} onChange={(e) => set({ thumbnail: e.target.value ? { url: e.target.value } : undefined })} /></label>
          <label className={field}>Auteur<Input value={embed.author?.name ?? ''} onChange={(e) => set({ author: e.target.value ? { ...embed.author, name: e.target.value } : undefined })} /></label>
          <label className={field}>Pied de page<Input value={embed.footer?.text ?? ''} onChange={(e) => set({ footer: e.target.value ? { ...embed.footer, text: e.target.value } : undefined })} /></label>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs text-muted">Champs ({fields.length}/{EMBED_LIMITS.fields})</legend>
          {fields.map((f, i) => (
            <div key={i} className="flex items-start gap-2">
              <Input aria-label={`Nom du champ ${i + 1}`} placeholder="Nom" value={f.name} onChange={(e) => set({ fields: fields.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
              <Input aria-label={`Valeur du champ ${i + 1}`} placeholder="Valeur" value={f.value} onChange={(e) => set({ fields: fields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} />
              <label className="flex items-center gap-1 pt-2 text-xs text-muted"><input type="checkbox" checked={f.inline === true} onChange={(e) => set({ fields: fields.map((x, j) => (j === i ? { ...x, inline: e.target.checked } : x)) })} />côte à côte</label>
              <Button size="sm" variant="secondary" type="button" aria-label={`Supprimer le champ ${i + 1}`} onClick={() => set({ fields: fields.filter((_, j) => j !== i) })}>✕</Button>
            </div>
          ))}
          <Button size="sm" variant="secondary" type="button" disabled={fields.length >= EMBED_LIMITS.fields} onClick={() => set({ fields: [...fields, { name: '', value: '' }] })}>Ajouter un champ</Button>
        </fieldset>
      </div>

      <div className="space-y-3">
        <EmbedPreview embed={embed} content={content} />
        {problems.length > 0 && (
          <ul role="alert" className="space-y-1 text-xs text-danger">
            {problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        )}
        {submitLabel && <Button type="button" disabled={busy || problems.length > 0} onClick={onSubmit}>{submitLabel}</Button>}
      </div>
    </div>
  );
}
