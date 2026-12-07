export interface SavedView<T> { id: string; name: string; value: T }

const MAX_VIEWS = 20;
const keyOf = (scope: string, userId: string) => `arasaka:views:${userId}:${scope}`;

/** Les vues sont propres au navigateur et à l'utilisateur (aucune donnée envoyée au serveur). */
export function loadViews<T>(scope: string, userId: string, storage: Pick<Storage, 'getItem'> = window.localStorage): SavedView<T>[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(keyOf(scope, userId)) ?? '[]');
    return Array.isArray(parsed)
      ? (parsed as SavedView<T>[]).filter((v) => typeof v?.id === 'string' && typeof v.name === 'string' && v.value !== undefined)
      : [];
  } catch {
    return [];
  }
}

export function saveViews<T>(scope: string, userId: string, views: SavedView<T>[], storage: Pick<Storage, 'setItem'> = window.localStorage): void {
  storage.setItem(keyOf(scope, userId), JSON.stringify(views.slice(0, MAX_VIEWS)));
}

/** Ajoute ou remplace (même nom, sans tenir compte de la casse) une vue ; renvoie la nouvelle liste. */
export function upsertView<T>(views: SavedView<T>[], name: string, value: T): SavedView<T>[] {
  const clean = name.trim().slice(0, 40);
  if (!clean) return views;
  const existing = views.find((v) => v.name.toLowerCase() === clean.toLowerCase());
  if (existing) return views.map((v) => (v === existing ? { ...v, value } : v));
  return [...views, { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: clean, value }].slice(0, MAX_VIEWS);
}
