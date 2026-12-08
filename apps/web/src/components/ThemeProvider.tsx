'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { DEFAULT_APPEARANCE, buildThemeCss, type AppearanceConfig } from '@/lib/appearance';

const CACHE_KEY = 'arasaka.appearance';
interface ThemeCtx { appearance: AppearanceConfig; setPreview: (a: AppearanceConfig | null) => void }
const Ctx = createContext<ThemeCtx>({ appearance: DEFAULT_APPEARANCE, setPreview: () => undefined });

/** Apparence courante (marque, logo, couleurs). Valeurs d'origine tant que rien n'est chargé. */
export function useAppearance(): AppearanceConfig {
  return useContext(Ctx).appearance;
}

/** Aperçu en direct depuis les paramètres : applique un brouillon sans l'enregistrer (null = retour à l'état enregistré). */
export function useThemePreview(): (a: AppearanceConfig | null) => void {
  return useContext(Ctx).setPreview;
}

const fetchAppearance = (url: string): Promise<AppearanceConfig> => fetch(url, { credentials: 'include' }).then((r) => (r.ok ? (r.json() as Promise<AppearanceConfig>) : Promise.reject(new Error('apparence indisponible'))));

/**
 * Applique le thème configuré dans les paramètres du site : variables de couleur + CSS personnalisé injectés dans <head>.
 * La dernière valeur connue est gardée en cache local pour éviter un flash aux visites suivantes.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [cached, setCached] = useState<AppearanceConfig | undefined>(undefined);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) setCached({ ...DEFAULT_APPEARANCE, ...(JSON.parse(raw) as Partial<AppearanceConfig>) });
    } catch {
      /* cache illisible : ignoré */
    }
  }, []);
  const { data } = useSWR<AppearanceConfig>('/api/v1/appearance', fetchAppearance, { revalidateOnFocus: false, shouldRetryOnError: false });
  const [preview, setPreview] = useState<AppearanceConfig | null>(null);
  const appearance = preview ?? data ?? cached ?? DEFAULT_APPEARANCE;

  useEffect(() => {
    if (data) {
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(data));
      } catch {
        /* stockage plein ou refusé */
      }
    }
  }, [data]);

  const value = useMemo(() => ({ appearance, setPreview }), [appearance]);
  const css = useMemo(() => buildThemeCss(appearance), [appearance]);
  useEffect(() => {
    let el = document.getElementById('arasaka-theme') as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = 'arasaka-theme';
      document.head.appendChild(el);
    }
    el.textContent = css;
  }, [css]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
