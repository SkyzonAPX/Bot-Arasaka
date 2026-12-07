'use client';

import { X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';

export function TagEditor({ userId, tags, canEdit, onChange }: { userId: string; tags: string[]; canEdit: boolean; onChange: () => void }) {
  const [value, setValue] = useState('');
  const send = async (body: { add?: string[]; remove?: string[] }) => {
    try {
      await apiFetch(`/api/v1/members/${userId}/tags`, { method: 'PUT', body });
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Modification impossible.');
    }
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {tags.length === 0 && <span className="text-sm text-muted">Aucune étiquette.</span>}
        {tags.map((t) => (
          <Badge key={t} tone="accent" className="gap-1">
            {t}
            {canEdit && (
              <button aria-label={`Retirer ${t}`} onClick={() => void send({ remove: [t] })}>
                <X className="h-3 w-3" aria-hidden />
              </button>
            )}
          </Badge>
        ))}
      </div>
      {canEdit && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) { void send({ add: [value.trim()] }); setValue(''); } }}>
          <Input className="max-w-48" aria-label="Nouvelle étiquette" placeholder="nouvelle-etiquette" maxLength={32} value={value} onChange={(e) => setValue(e.target.value)} />
          <Button size="sm" type="submit" disabled={!value.trim()}>Ajouter</Button>
        </form>
      )}
    </div>
  );
}
