/** Compteur à fenêtre glissante : conserve les occurrences récentes (avec un identifiant optionnel). */
export class SlidingWindow {
  private readonly entries = new Map<string, { at: number; id: string }[]>();

  /** Ajoute une occurrence et renvoie celles qui restent dans la fenêtre (la nouvelle comprise). */
  add(key: string, at: number, windowMs: number, id = ''): { at: number; id: string }[] {
    const list = (this.entries.get(key) ?? []).filter((e) => at - e.at < windowMs);
    list.push({ at, id });
    this.entries.set(key, list.slice(-1000));
    return list;
  }

  count(key: string, at: number, windowMs: number): number {
    return (this.entries.get(key) ?? []).filter((e) => at - e.at < windowMs).length;
  }

  clear(): void {
    this.entries.clear();
  }
}
