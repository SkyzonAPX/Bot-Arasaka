'use client';

import { isSafeCss } from '@arasaka/shared';
import { ImagePlus, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSWRConfig } from 'swr';
import { toast } from 'sonner';
import { Field } from '@/components/Form';
import { Panel } from '@/components/Panel';
import { useThemePreview } from '@/components/ThemeProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { DEFAULT_APPEARANCE, THEME_PRESETS, contrast, type AppearanceConfig } from '@/lib/appearance';

const MAX_LOGO_BYTES = 150 * 1024;
type ColorKey = 'accentColor' | 'backgroundColor' | 'surfaceColor' | 'textColor';
const COLORS: { key: ColorKey; label: string; fallback: string }[] = [
  { key: 'accentColor', label: 'Couleur d’accent', fallback: '#d6243f' },
  { key: 'backgroundColor', label: 'Arrière-plan', fallback: '#0b0b0d' },
  { key: 'surfaceColor', label: 'Surfaces (panneaux, barre latérale)', fallback: '#111113' },
  { key: 'textColor', label: 'Texte', fallback: '#ececee' },
];

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    r.readAsDataURL(file);
  });
}

/** Personnalisation du site : marque, logo, couleurs, thèmes prêts à l'emploi et CSS libre, avec aperçu en direct. */
export function AppearanceSettings({ saved }: { saved: AppearanceConfig }) {
  const setPreview = useThemePreview();
  const { mutate } = useSWRConfig();
  const [draft, setDraft] = useState<AppearanceConfig>({ ...DEFAULT_APPEARANCE, ...saved });
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const cssOk = useMemo(() => isSafeCss(draft.customCss), [draft.customCss]);
  const dirty = JSON.stringify(draft) !== JSON.stringify({ ...DEFAULT_APPEARANCE, ...saved });
  const lowContrast = draft.textColor && draft.backgroundColor && contrast(draft.textColor, draft.backgroundColor) < 4.5;

  // Aperçu en direct : le brouillon s'applique au site entier ; quitter la page sans enregistrer le retire.
  useEffect(() => {
    setPreview(dirty && cssOk ? draft : null);
  }, [draft, dirty, cssOk, setPreview]);
  useEffect(() => () => setPreview(null), [setPreview]);

  const set = <K extends keyof AppearanceConfig>(key: K, value: AppearanceConfig[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function pickLogo(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return void toast.error('Format accepté : PNG, JPEG, WebP ou GIF.');
    if (file.size > MAX_LOGO_BYTES) return void toast.error('Image trop lourde (150 Ko maximum).');
    try {
      set('logoUrl', await readFile(file));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Lecture impossible.');
    }
  }

  async function save() {
    setBusy(true);
    try {
      await apiFetch('/api/v1/config/appearance', { method: 'PUT', body: draft });
      await mutate('/api/v1/appearance');
      await mutate('/api/v1/config');
      toast.success('Apparence enregistrée.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Apparence du site" className="max-w-3xl" bodyClassName="space-y-6">
      <p className="text-xs text-muted">Les changements s’affichent en direct sur tout le site ; ils ne sont conservés pour les autres membres du staff qu’après enregistrement.</p>

      <section className="space-y-3">
        <h3 className="text-[13px] font-medium">Thèmes prêts à l’emploi</h3>
        <div className="flex flex-wrap gap-2">
          {THEME_PRESETS.map((p) => (
            <Button
              key={p.id}
              variant="secondary"
              size="sm"
              onClick={() => setDraft((d) => ({ ...d, accentColor: p.accentColor, backgroundColor: p.backgroundColor, surfaceColor: p.surfaceColor, textColor: p.textColor }))}
            >
              <span aria-hidden className="h-3 w-3 rounded-full border border-line" style={{ background: p.accentColor ?? '#d6243f' }} />
              {p.label}
            </Button>
          ))}
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Nom affiché" hint="Barre latérale, page de connexion et titre de l’onglet.">
          <Input value={draft.brandName} maxLength={40} onChange={(e) => set('brandName', e.target.value)} />
        </Field>
        <Field label="Sous-titre">
          <Input value={draft.tagline} maxLength={60} onChange={(e) => set('tagline', e.target.value)} />
        </Field>
      </section>

      <section className="space-y-2">
        <h3 className="text-[13px] font-medium">Logo</h3>
        <div className="flex flex-wrap items-center gap-3">
          {draft.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={draft.logoUrl} alt="Aperçu du logo" referrerPolicy="no-referrer" className="h-12 w-12 rounded-lg border border-line bg-bg object-contain" />
          ) : (
            <span className="flex h-12 w-12 items-center justify-center rounded-lg border border-dashed border-line text-xs text-faint">défaut</span>
          )}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
          <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}><ImagePlus className="h-4 w-4" aria-hidden />Importer une image</Button>
          {draft.logoUrl && <Button variant="ghost" size="sm" onClick={() => set('logoUrl', null)}><Trash2 className="h-4 w-4" aria-hidden />Retirer</Button>}
        </div>
        <Field label="…ou adresse d’une image (https)">
          <Input
            value={draft.logoUrl && draft.logoUrl.startsWith('https://') ? draft.logoUrl : ''}
            placeholder="https://exemple.fr/logo.png"
            onChange={(e) => set('logoUrl', e.target.value.trim() === '' ? null : e.target.value.trim())}
          />
        </Field>
        <p className="text-xs text-muted">PNG, JPEG, WebP ou GIF, 150 Ko maximum, de préférence carré.</p>
      </section>

      <section className="space-y-3">
        <h3 className="text-[13px] font-medium">Couleurs</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {COLORS.map(({ key, label, fallback }) => (
            <div key={key} className="flex items-center gap-2.5 text-[13px]">
              <input
                type="color"
                aria-label={label}
                value={draft[key] ?? fallback}
                onChange={(e) => set(key, e.target.value)}
                className="h-9 w-12 shrink-0 cursor-pointer rounded-md border border-line bg-transparent p-0.5"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{label}</span>
                <span className="block font-mono text-xs text-muted">{draft[key] ?? 'thème d’origine'}</span>
              </span>
              {draft[key] && <Button variant="ghost" size="sm" onClick={() => set(key, null)} aria-label={`Réinitialiser : ${label}`}><RotateCcw className="h-3.5 w-3.5" aria-hidden /></Button>}
            </div>
          ))}
        </div>
        {lowContrast && <p className="text-xs text-warning">Contraste faible entre le texte et l’arrière-plan : la lecture sera difficile.</p>}
      </section>

      <section className="space-y-2">
        <Field
          label="CSS personnalisé"
          hint={<>Avancé. Appliqué après le thème, sur tout le site (ex. <code className="font-mono">{'.font-display { letter-spacing: 0 }'}</code>). Interdits : <code className="font-mono">@import</code>, <code className="font-mono">url()</code> externe, antislash.</>}
        >
          <textarea
            value={draft.customCss}
            maxLength={8000}
            rows={8}
            spellCheck={false}
            onChange={(e) => set('customCss', e.target.value)}
            className="w-full rounded-md border border-line bg-surface p-3 font-mono text-xs text-fg hover:border-faint/60 focus-visible:border-accent/60"
          />
        </Field>
        <div className="flex justify-between text-xs">
          <span className={cssOk ? 'text-muted' : 'text-danger'}>{cssOk ? 'CSS valide.' : 'CSS refusé : contient une construction interdite.'}</span>
          <span className="text-faint tabular">{draft.customCss.length} / 8000</span>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-4">
        <Button variant="primary" disabled={busy || !dirty || !cssOk || draft.brandName.trim() === ''} onClick={() => void save()}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
        <Button variant="ghost" disabled={busy || !dirty} onClick={() => setDraft({ ...DEFAULT_APPEARANCE, ...saved })}>Annuler les changements</Button>
        <Button variant="ghost" disabled={busy} onClick={() => setDraft({ ...DEFAULT_APPEARANCE })}>Tout remettre par défaut</Button>
      </div>
    </Panel>
  );
}
