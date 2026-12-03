import type { CatalogItem } from '@/lib/catalog'
import { pendingInScope } from '@/lib/watchlist'

/**
 * Candidates for «¿Qué vemos hoy?», deterministic on the lists and in their
 * priority order:
 * 1. Hogar titles nobody has finished yet (to start together), else
 * 2. any title still in Hogar (someone has it pending), else
 * 3. the viewer's own Para mí.
 */
export function getWatchTonightCandidates(items: CatalogItem[]): CatalogItem[] {
  const hogar = pendingInScope(items, 'shared')
  const fresh = hogar.filter(
    (item) =>
      item.ownShared?.status !== 'watched' &&
      item.partnerShared?.status !== 'watched',
  )
  if (fresh.length > 0) return fresh
  if (hogar.length > 0) return hogar
  return pendingInScope(items, 'personal')
}

/**
 * Random but reproducible pick (injectable RNG for tests). Returns null only
 * when there is nothing left to watch.
 */
export function pickWatchTonight(
  items: CatalogItem[],
  rng: () => number = Math.random,
): CatalogItem | null {
  const candidates = getWatchTonightCandidates(items)
  if (candidates.length === 0) return null
  const index = Math.min(
    candidates.length - 1,
    Math.floor(rng() * candidates.length),
  )
  return candidates[index]
}
