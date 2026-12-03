import type { CatalogItem, WatchScope } from '@/lib/catalog'
import { sortByWatchlistPosition } from '@/lib/catalog-order'

/**
 * Which pending queue the viewer is looking at.
 *
 * `shared`   -> the household queue: every title the viewer or their partner
 *               has pending as 'shared'. Both members see and reorder the same
 *               list, so the order lives in household_watchlist_order.
 * `personal` -> the viewer's own queue: only the titles they marked 'personal'.
 *               Private to them, reordered only by them, and unaffected by
 *               whatever their partner does.
 *
 * The two are genuinely independent: a title can hold a position in both at
 * once (partner marked it shared, viewer marked it personal).
 */
export type WatchlistScope = WatchScope

export const WATCHLIST_SCOPES: WatchlistScope[] = ['shared', 'personal']

/**
 * A title belongs to the shared household queue when the viewer or their partner
 * still has it pending *as shared*. A partner holding it as personal does not
 * put it in the household queue.
 */
export function isInSharedWatchlist(item: CatalogItem): boolean {
  const partnerPendingShared =
    item.partnerStatus === 'watchlist' && item.partnerScope === 'shared'
  const ownPendingShared =
    item.ownStatus === 'watchlist' && item.ownScope === 'shared'
  return partnerPendingShared || ownPendingShared
}

/** A title belongs to the viewer's personal queue only through their own row. */
export function isInPersonalWatchlist(item: CatalogItem): boolean {
  return item.ownStatus === 'watchlist' && item.ownScope === 'personal'
}

/** True when the viewer has it pending in the given queue. */
export function isPendingInScope(
  item: CatalogItem,
  scope: WatchlistScope,
): boolean {
  return scope === 'shared'
    ? isInSharedWatchlist(item)
    : isInPersonalWatchlist(item)
}

/**
 * Titles pending in the given queue, sorted by *that* queue's position.
 *
 * The catalog array can only carry one order at a time, and it is sorted by
 * whichever queue was attached last; filtering it without re-sorting showed the
 * household queue in the personal queue's fallback order (and sent that order
 * to the reorder RPC as the base list).
 */
export function pendingInScope(
  items: CatalogItem[],
  scope: WatchlistScope,
): CatalogItem[] {
  return sortByWatchlistPosition(
    items.filter((item) => isPendingInScope(item, scope)),
    scope,
  )
}

/** Both queues at once, in the order the viewer sees them. */
export interface WatchlistSections {
  shared: CatalogItem[]
  personal: CatalogItem[]
  total: number
}

export function watchlistSections(items: CatalogItem[]): WatchlistSections {
  const shared = pendingInScope(items, 'shared')
  const personal = pendingInScope(items, 'personal')
  return { shared, personal, total: shared.length + personal.length }
}

/** Pluralized label for the watchlist count («N títulos pendientes»). */
export function watchlistCountLabel(count: number): string {
  return `${count} título${count === 1 ? '' : 's'} en la lista`
}

/** Human label for a queue, used in section headers and filter chips. */
export function watchlistScopeLabel(scope: WatchlistScope): string {
  return scope === 'shared' ? 'Para el hogar' : 'Solo para mí'
}

/** One «send to queue» action offered for a title. */
export interface QueueSendOption {
  scope: WatchlistScope
  label: string
}

/**
 * Queues a title can still be sent to, with a label that says what will happen
 * to the viewer's own state, so nothing changes silently:
 *   - not in the catalog / no own status: «Añadir a …»
 *   - pending in the other queue:          «Mover a …»
 *   - currently watching:                  «Pasar a …» (stops «Viendo»)
 *   - already watched:                     «Ver otra vez en …» (the rating and
 *                                          review stay; it leaves «Vistos»)
 * Queues the title is already in are not offered. `null` = not in the catalog.
 */
export function queueSendOptions(item: CatalogItem | null): QueueSendOption[] {
  return WATCHLIST_SCOPES.flatMap((scope) => {
    const target = watchlistScopeLabel(scope)
    if (!item) return [{ scope, label: `Añadir a ${target}` }]
    if (isPendingInScope(item, scope)) return []
    const label =
      item.ownStatus === 'watched'
        ? `Ver otra vez en ${target}`
        : item.ownStatus === 'watching'
          ? `Pasar a ${target}`
          : item.ownStatus === 'watchlist'
            ? `Mover a ${target}`
            : `Añadir a ${target}`
    return [{ scope, label }]
  })
}
