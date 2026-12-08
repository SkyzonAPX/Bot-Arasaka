import type { AppearanceConfig } from '@arasaka/shared';

export type { AppearanceConfig };

export const DEFAULT_APPEARANCE: AppearanceConfig = {
  brandName: 'Arasaka',
  tagline: 'Console d’administration',
  logoUrl: null,
  accentColor: null,
  backgroundColor: null,
  surfaceColor: null,
  textColor: null,
  customCss: '',
};

export interface ThemePreset { id: string; label: string; accentColor: string | null; backgroundColor: string | null; surfaceColor: string | null; textColor: string | null }

/** Thèmes prêts à l'emploi : remplissent les quatre couleurs d'un coup (null partout = thème d'origine). */
export const THEME_PRESETS: ThemePreset[] = [
  { id: 'arasaka', label: 'Arasaka (défaut)', accentColor: null, backgroundColor: null, surfaceColor: null, textColor: null },
  { id: 'ocean', label: 'Océan', accentColor: '#3b82f6', backgroundColor: '#0a0f1a', surfaceColor: '#0f1626', textColor: '#e6edf7' },
  { id: 'foret', label: 'Forêt', accentColor: '#22a06b', backgroundColor: '#0a110e', surfaceColor: '#0f1814', textColor: '#e7efe9' },
  { id: 'violet', label: 'Violet', accentColor: '#8b5cf6', backgroundColor: '#0d0b14', surfaceColor: '#141120', textColor: '#ece9f5' },
  { id: 'ambre', label: 'Ambre', accentColor: '#e0881a', backgroundColor: '#100d08', surfaceColor: '#17130c', textColor: '#f1ece2' },
  { id: 'clair', label: 'Clair', accentColor: '#d6243f', backgroundColor: '#f6f6f8', surfaceColor: '#ffffff', textColor: '#18181b' },
];

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Luminance relative (WCAG), 0 = noir, 1 = blanc. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Texte lisible (blanc ou presque noir) sur un fond donné. */
export function readableOn(hex: string): string {
  return luminance(hex) > 0.4 ? '#111113' : '#ffffff';
}

/** Rapport de contraste WCAG entre deux couleurs. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (a: string, b: string, pct: number) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;

/** CSS du thème : variables de couleur dérivées des quelques choix, puis CSS personnalisé en dernier. */
export function buildThemeCss(a: AppearanceConfig): string {
  const v: string[] = [];
  const bg = a.backgroundColor;
  const surface = a.surfaceColor ?? (bg ? mix('#ffffff', bg, luminance(bg) > 0.4 ? 100 : 4) : null);
  const fg = a.textColor ?? (bg ? (luminance(bg) > 0.4 ? '#18181b' : '#ececee') : null);
  if (a.accentColor) v.push(`--color-accent:${a.accentColor}`, `--color-accent-fg:${readableOn(a.accentColor)}`);
  if (bg) v.push(`--color-bg:${bg}`);
  if (surface) {
    v.push(`--color-surface:${surface}`);
    if (fg) v.push(`--color-elevated:${mix(fg, surface, 5)}`, `--color-hover:${mix(fg, surface, 9)}`, `--color-line:${mix(fg, surface, 14)}`, `--color-line-soft:${mix(fg, surface, 8)}`);
  }
  if (fg) {
    v.push(`--color-fg:${fg}`);
    if (bg) v.push(`--color-muted:${mix(fg, bg, 58)}`, `--color-faint:${mix(fg, bg, 38)}`);
  }
  const light = bg ? luminance(bg) > 0.4 : false;
  const parts: string[] = [];
  if (v.length) parts.push(`:root{${v.join(';')}}`);
  if (light) parts.push(':root{color-scheme:light}select,input,textarea,input[type=date]{color-scheme:light}');
  if (a.customCss.trim()) parts.push(a.customCss);
  return parts.join('\n');
}
