import type { CatalogItem, WatchScope } from '@/lib/catalog'
import type { TitleProgress } from '@/lib/episode-progress'

export interface ContinueEntry {
  item: CatalogItem
  /** The list the viewer is watching it in (Hogar first when both). */
  scope: WatchScope
}

/**
 * «Continuar viendo»: what the viewer has as «Viendo» in either list, most
 * recently touched first (last episode marked, else the last status change).
 * Each title appears once.
 */
export function continueWatching(
  items: CatalogItem[],
  progress: Map<string, TitleProgress> | undefined,
): ContinueEntry[] {
  const entries: Array<ContinueEntry & { at: string }> = []
  for (const item of items) {
    const scope: WatchScope | null =
      item.ownShared?.status === 'watching'
        ? 'shared'
        : item.ownPersonal?.status === 'watching'
          ? 'personal'
          : null
    if (!scope) continue
    const participation = scope === 'shared' ? item.ownShared : item.ownPersonal
    const lastEpisode = progress?.get(item.title.id)?.lastWatchedAt ?? null
    const updated = participation?.updatedAt ?? ''
    const at = lastEpisode && lastEpisode > updated ? lastEpisode : updated
    entries.push({ item, scope, at })
  }
  return entries
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .map(({ item, scope }) => ({ item, scope }))
}

/** Titles of several lists, each once, in the order first seen. */
export function uniqueTitles(items: CatalogItem[]): CatalogItem[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    if (seen.has(item.title.id)) return false
    seen.add(item.title.id)
    return true
  })
}
