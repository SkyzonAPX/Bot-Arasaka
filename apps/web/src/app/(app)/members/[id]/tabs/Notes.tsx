'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import type { Note } from '@/lib/types';

export function Notes({ userId, notes, onChange }: { userId: string; notes: Note[]; onChange: () => void }) {
  const [content, setContent] = useState('');
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Action impossible.');
  return (
    <div className="space-y-4">
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void apiFetch(`/api/v1/members/${userId}/note`, { method: 'POST', body: { content } }).then(() => { setContent(''); onChange(); }).catch(fail); }}>
        <textarea aria-label="Nouvelle note" className="min-h-20 w-full rounded-md border border-line bg-surface p-2 text-sm" maxLength={2000} placeholder="Note interne (jamais visible du membre)" value={content} onChange={(e) => setContent(e.target.value)} />
        <Button type="submit" variant="primary" disabled={!content.trim()}>Ajouter la note</Button>
      </form>
      {notes.length === 0 ? <p className="text-sm text-muted">Aucune note.</p> : (
        <ul className="space-y-2">
          {notes.map((n) => (
            <li key={n.id} className="rounded-xl border border-line bg-surface p-3 text-sm">
              <p className="whitespace-pre-wrap">{n.content}</p>
              <p className="mt-1 text-xs text-muted"><span className="font-mono">{n.authorId}</span> · {formatDate(n.createdAt)}
                <button className="ml-3 text-danger hover:underline" onClick={() => void apiFetch(`/api/v1/notes/${n.id}`, { method: 'DELETE' }).then(onChange).catch(fail)}>Supprimer</button>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
