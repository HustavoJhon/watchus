import type {
  CatalogItem,
  Participation,
  WatchScope,
  WatchStatus,
} from '@/lib/catalog'
import { sortByWatchlistPosition } from '@/lib/catalog-order'

/**
 * Which list the viewer is looking at.
 *
 * `shared`   -> Hogar: what the household plans to watch together. Both
 *               members see and reorder the same list (household_watchlist_order)
 *               and each one has their own status in it.
 * `personal` -> Para mí: the viewer's own list. Private to them, reordered only
 *               by them, and unaffected by whatever their partner does.
 *
 * The two are independent: a title can hold a position in both at once, with a
 * different status in each.
 */
export type WatchlistScope = WatchScope

export const WATCHLIST_SCOPES: WatchlistScope[] = ['shared', 'personal']

/**
 * A title is in Hogar while it holds a position there. The server keeps that
 * table as the exact projection of «some member has not finished it yet», so
 * the position is the authoritative answer, also for a database without
 * participations.
 */
export function isInSharedWatchlist(item: CatalogItem): boolean {
  return item.sharedPosition != null
}

/** A title is in the viewer's Para mí while it holds a position there. */
export function isInPersonalWatchlist(item: CatalogItem): boolean {
  return item.personalPosition != null
}

/** True when the title is in the given list. */
export function isPendingInScope(
  item: CatalogItem,
  scope: WatchlistScope,
): boolean {
  return scope === 'shared'
    ? isInSharedWatchlist(item)
    : isInPersonalWatchlist(item)
}

/**
 * Titles in the given list, sorted by *that* list's position.
 *
 * The catalog array can only carry one order at a time, so each list is sorted
 * by its own position before it is shown or sent to the reorder RPC.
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

/** Both lists at once, in the order the viewer sees them. */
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

/** Pluralized label for the list count («N títulos en la lista»). */
export function watchlistCountLabel(count: number): string {
  return `${count} título${count === 1 ? '' : 's'} en la lista`
}

/** Human name of a list, used in headers, menus and messages. */
export function watchlistScopeLabel(scope: WatchlistScope): string {
  return scope === 'shared' ? 'Hogar' : 'Para mí'
}

/**
 * The viewer's status in one list. A title the viewer is not taking part in yet
 * reads as pending when it is in the list anyway (Hogar, added by the partner
 * before the viewer took part), and null otherwise.
 */
export function listStatusOf(
  item: CatalogItem,
  scope: WatchlistScope,
): WatchStatus | null {
  const own = scope === 'shared' ? item.ownShared : item.ownPersonal
  if (own) return own.status
  return isPendingInScope(item, scope) ? 'watchlist' : null
}

/** The partner's status in Hogar (pending when they take part but have no row). */
export function partnerListStatusOf(item: CatalogItem): WatchStatus | null {
  return item.partnerShared?.status ?? null
}

/** One «send to list» action offered for a title. */
export interface QueueSendOption {
  scope: WatchlistScope
  label: string
}

/**
 * Lists a title can still be added to, worded after what will happen:
 *   - not in the list and never finished there: «Añadir a …»
 *   - finished there before:                   «Ver otra vez en …» (the
 *                                               completion date, rating and
 *                                               review are kept)
 * Lists the title is already in are not offered. `null` = not in the catalog.
 * `scopes`: the lists the viewer has (see `useListScopes`).
 */
export function queueSendOptions(
  item: CatalogItem | null,
  scopes: WatchlistScope[] = WATCHLIST_SCOPES,
): QueueSendOption[] {
  return scopes.flatMap((scope) => {
    const target = watchlistScopeLabel(scope)
    if (!item) return [{ scope, label: `Añadir a ${target}` }]
    if (isPendingInScope(item, scope)) return []
    const own = scope === 'shared' ? item.ownShared : item.ownPersonal
    const label =
      own?.status === 'watched'
        ? `Ver otra vez en ${target}`
        : `Añadir a ${target}`
    return [{ scope, label }]
  })
}

/**
 * Optimistic version of `set_title_status`: the viewer's participation in one
 * list changes and, if that takes the title out of the list, its position goes
 * and the positions after it close the gap. Mirrors the server:
 *   - Para mí: out as soon as the viewer finished it.
 *   - Hogar:   out once nobody is left (the partner finished it too, or is not
 *              taking part); in again, at the end, when it is no longer finished.
 */
export function applyStatusChange(
  items: CatalogItem[],
  titleId: string,
  scope: WatchlistScope,
  status: WatchStatus,
  now: string = new Date().toISOString(),
): CatalogItem[] {
  const target = items.find((item) => item.title.id === titleId)
  if (!target) return items

  const previous = scope === 'shared' ? target.ownShared : target.ownPersonal
  const next: Participation = {
    status,
    startedAt: status === 'watchlist' ? null : (previous?.startedAt ?? now),
    completedAt: status === 'watched' ? now : (previous?.completedAt ?? null),
    updatedAt: now,
  }

  const partnerActive =
    target.partnerShared != null && target.partnerShared.status !== 'watched'
  const stillListed =
    status !== 'watched' || (scope === 'shared' && partnerActive)
  const position = scope === 'shared' ? 'sharedPosition' : 'personalPosition'
  const was = target[position]
  const max = Math.max(0, ...items.map((item) => item[position] ?? 0))

  return items.map((item) => {
    if (item.title.id === titleId) {
      return {
        ...item,
        [scope === 'shared' ? 'ownShared' : 'ownPersonal']: next,
        [position]: stillListed ? (was ?? max + 1) : null,
      }
    }
    const other = item[position]
    if (!stillListed && was != null && other != null && other > was) {
      return { ...item, [position]: other - 1 }
    }
    return item
  })
}

const STATUS_WORDS: Record<WatchStatus, string> = {
  watchlist: 'Pendiente',
  watching: 'Viendo',
  watched: 'Visto',
}

/**
 * One discreet line for a list card: the viewer's status there and, in Hogar,
 * where the partner is when that matters («Visto · falta tu pareja»). The
 * partner's Para mí is never mentioned (it is private and not loaded).
 */
export function listCardStatus(
  item: CatalogItem,
  scope: WatchlistScope,
): { status: WatchStatus | null; text: string } {
  const status = listStatusOf(item, scope)
  if (!status) return { status: null, text: '' }
  const own = STATUS_WORDS[status]
  if (scope !== 'shared' || !item.partnerShared) return { status, text: own }

  const partner = item.partnerShared.status
  if (status === 'watched' && partner !== 'watched') {
    return {
      status,
      text: `${own} · ${partner === 'watching' ? 'tu pareja lo está viendo' : 'falta tu pareja'}`,
    }
  }
  if (status !== 'watched' && partner === 'watched') {
    return { status, text: `${own} · tu pareja ya lo vio` }
  }
  if (status !== 'watching' && partner === 'watching') {
    return { status, text: `${own} · tu pareja lo está viendo` }
  }
  return { status, text: own }
}

/**
 * Titles the viewer finished in a list that are no longer in it, most recent
 * first: the list's history, from where a title can be queued again. In Hogar
 * a title only leaves once both finished, so one the partner still has
 * pending is not «terminado» yet.
 */
export function finishedInScope(
  items: CatalogItem[],
  scope: WatchlistScope,
): CatalogItem[] {
  const completedAt = (item: CatalogItem) =>
    (scope === 'shared' ? item.ownShared : item.ownPersonal)?.completedAt ?? ''
  return items
    .filter((item) => {
      const own = scope === 'shared' ? item.ownShared : item.ownPersonal
      return own?.status === 'watched' && !isPendingInScope(item, scope)
    })
    .sort((a, b) => (completedAt(a) < completedAt(b) ? 1 : -1))
}
