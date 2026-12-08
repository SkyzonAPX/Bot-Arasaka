'use client';

import type { EmbedDraft } from '@arasaka/shared';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmbedBuilder } from '@/components/EmbedBuilder';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { apiFetch } from '@/lib/api';
import { useApi } from '@/lib/hooks';

interface Channel { id: string; name: string; type: string }
interface Template { id: string; name: string; embed: EmbedDraft }

export default function NewMessagePage() {
  const router = useRouter();
  const { data: chans } = useApi<{ channels: Channel[] }>('/api/v1/channels');
  const { data: tpls, mutate: refreshTpls } = useApi<{ items: Template[] }>('/api/v1/messages/templates');
  const [channelId, setChannelId] = useState('');
  const [content, setContent] = useState('');
  const [embed, setEmbed] = useState<EmbedDraft>({ color: 0xd6243f });
  const [when, setWhen] = useState('');
  const [tplName, setTplName] = useState('');
  const [busy, setBusy] = useState(false);

  const payload = () => ({ channelId, content: content || null, embed });
  async function submit() {
    if (!channelId) return void toast.error('Choisissez un salon.');
    setBusy(true);
    try {
      if (when) {
        await apiFetch('/api/v1/messages/scheduled', { method: 'POST', body: { ...payload(), runAt: new Date(when).toISOString() } });
        toast.success('Annonce programmée.');
      } else {
        await apiFetch('/api/v1/messages', { method: 'POST', body: payload() });
        toast.success('Message publié.');
      }
      router.push('/messages');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Envoi impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function saveTemplate() {
    try {
      await apiFetch('/api/v1/messages/templates', { method: 'POST', body: { name: tplName, embed } });
      toast.success('Modèle enregistré.');
      setTplName('');
      await refreshTpls();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Enregistrement impossible.');
    }
  }

  return (
    <div className="space-y-6">
      <Link href="/messages" className="inline-flex items-center gap-1.5 text-xs text-muted transition-colors hover:text-fg"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />Messages</Link>
      <PageHeader title="Nouveau message" description="Composez un message ou un embed, vérifiez l’aperçu, puis publiez-le tout de suite ou programmez-le." />
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-muted">Salon
          <Select className="mt-1 block" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
            <option value="">Choisir…</option>
            {chans?.channels.filter((c) => c.type === 'text').map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
          </Select>
        </label>
        <label className="text-xs text-muted [&>*]:mt-1 [&>*]:block">Programmer (vide = envoyer maintenant)
          <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </label>
        <label className="text-xs text-muted">Charger un modèle
          <Select className="mt-1 block" value="" onChange={(e) => { const t = tpls?.items.find((x) => x.id === e.target.value); if (t) setEmbed(t.embed); }}>
            <option value="">Choisir…</option>
            {tpls?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </label>
      </div>
      <EmbedBuilder embed={embed} onChange={setEmbed} content={content} onContentChange={setContent} submitLabel={when ? 'Programmer' : 'Publier'} onSubmit={() => void submit()} busy={busy} />
      <div className="flex items-end gap-2 border-t border-line pt-4">
        <label className="text-xs text-muted">Enregistrer comme modèle<Input value={tplName} onChange={(e) => setTplName(e.target.value)} maxLength={60} /></label>
        <Button size="sm" variant="secondary" disabled={!tplName.trim()} onClick={() => void saveTemplate()}>Enregistrer</Button>
      </div>
    </div>
  );
}
