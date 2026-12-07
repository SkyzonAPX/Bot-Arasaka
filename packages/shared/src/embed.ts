/** Limites des embeds Discord, partagées par le serveur (validation) et le tableau de bord (aperçu). */
export const EMBED_LIMITS = { title: 256, description: 4096, fields: 25, fieldName: 256, fieldValue: 1024, footer: 2048, author: 256, total: 6000, content: 2000 } as const;

export interface EmbedDraft {
  title?: string | undefined;
  description?: string | undefined;
  url?: string | undefined;
  color?: number | undefined;
  fields?: { name: string; value: string; inline?: boolean | undefined }[] | undefined;
  footer?: { text: string; iconUrl?: string | undefined } | undefined;
  author?: { name: string; iconUrl?: string | undefined; url?: string | undefined } | undefined;
  image?: { url: string } | undefined;
  thumbnail?: { url: string } | undefined;
}

const isHttps = (v: string | undefined) => {
  if (!v) return true;
  try {
    return new URL(v).protocol === 'https:';
  } catch {
    return false;
  }
};

/** Liste lisible des problèmes d'un brouillon d'embed (vide = publiable). Le serveur revalide toujours. */
export function embedProblems(e: EmbedDraft): string[] {
  const out: string[] = [];
  const len = (s: string | undefined) => s?.length ?? 0;
  if (len(e.title) > EMBED_LIMITS.title) out.push(`Titre : ${EMBED_LIMITS.title} caractères maximum.`);
  if (len(e.description) > EMBED_LIMITS.description) out.push(`Description : ${EMBED_LIMITS.description} caractères maximum.`);
  if ((e.fields?.length ?? 0) > EMBED_LIMITS.fields) out.push(`${EMBED_LIMITS.fields} champs maximum.`);
  e.fields?.forEach((f, i) => {
    if (len(f.name) > EMBED_LIMITS.fieldName) out.push(`Champ ${i + 1} : nom trop long.`);
    if (len(f.value) > EMBED_LIMITS.fieldValue) out.push(`Champ ${i + 1} : valeur trop longue.`);
    if (!f.name.trim() || !f.value.trim()) out.push(`Champ ${i + 1} : nom et valeur obligatoires.`);
  });
  if (len(e.footer?.text) > EMBED_LIMITS.footer) out.push(`Pied de page : ${EMBED_LIMITS.footer} caractères maximum.`);
  if (len(e.author?.name) > EMBED_LIMITS.author) out.push(`Auteur : ${EMBED_LIMITS.author} caractères maximum.`);
  const total = len(e.title) + len(e.description) + len(e.footer?.text) + len(e.author?.name) + (e.fields ?? []).reduce((n, f) => n + len(f.name) + len(f.value), 0);
  if (total > EMBED_LIMITS.total) out.push(`Total : ${total}/${EMBED_LIMITS.total} caractères (limite Discord dépassée).`);
  for (const [label, url] of [['Lien du titre', e.url], ['Image', e.image?.url], ['Miniature', e.thumbnail?.url], ['Icône du pied de page', e.footer?.iconUrl], ['Icône de l’auteur', e.author?.iconUrl], ['Lien de l’auteur', e.author?.url]] as const) {
    if (!isHttps(url)) out.push(`${label} : seules les URL https sont autorisées.`);
  }
  const hasContent = !!(e.title || e.description || e.fields?.length || e.image?.url || e.thumbnail?.url || e.author?.name);
  if (!hasContent) out.push('L’embed est vide.');
  return out;
}
