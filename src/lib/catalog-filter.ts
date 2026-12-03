import type { CatalogItem, WatchStatus } from '@/lib/catalog'
import { prepareQuery, scoreNames } from '@/lib/search-text'
import type { PreparedQuery } from '@/lib/search-text'
import { isPendingInScope } from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'

/** Media-type filter. */
export type MediaTypeFilter = 'all' | 'movie' | 'tv'

/**
 * Watch-status filter. `none` means the title has no state at all yet
 * (added to the catalog but nothing decided); it matches ownStatus === null.
 */
export type StatusFilter = 'all' | 'none' | WatchStatus

/** Favorite filter. */
export type FavoriteFilter = 'all' | 'favorites'

/**
 * Which pending queue to narrow to: `all` (no narrowing), the household queue
 * or the viewer's personal one. Combines with «Todos» and «Pendientes»; it is
 * inert for the other statuses, which by definition are in no queue.
 */
export type ScopeFilter = 'all' | WatchlistScope

/**
 * How the catalog is organized on screen. Three independent questions:
 *   - `library`: everything we have (newest incorporation first).
 *   - `queue`:   what to watch next, in each queue's priority order.
 *   - `recent`:  what was just added, by incorporation date.
 * Priority (queue) and recency (incorporation date) are never mixed: adding a
 * title recently does not move it up any queue.
 */
export type CatalogView = 'library' | 'queue' | 'recent'

export const CATALOG_VIEWS: CatalogView[] = ['queue', 'recent', 'library']

export interface CatalogFilters {
  view: CatalogView
  type: MediaTypeFilter
  status: StatusFilter
  favorites: FavoriteFilter
  scope: ScopeFilter
  /**
   * Local in-catalog search (no TMDB call): translated or original title,
   * ignoring case and accents, tolerant to small typos.
   */
  query: string
}

export const DEFAULT_FILTERS: CatalogFilters = {
  view: 'library',
  type: 'all',
  status: 'all',
  favorites: 'all',
  scope: 'all',
  query: '',
}

/**
 * Builds the full search object for a link into the catalog, so every caller
 * only spells out what differs from the defaults.
 */
export function catalogSearch(
  patch: Partial<CatalogFilters> = {},
): CatalogFilters {
  return { ...DEFAULT_FILTERS, ...patch }
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === 'string' &&
    (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback
}

/**
 * Validates the catalog's URL search params. Unknown values fall back to the
 * defaults. Links from before views existed (`/app/watchlist`, the dashboard)
 * used `status=watchlist` to mean «the queues»; without an explicit `view` they
 * still open the queue view.
 */
export function parseCatalogSearch(
  search: Record<string, unknown>,
): CatalogFilters {
  const status = oneOf<StatusFilter>(
    search.status,
    ['all', 'none', 'watchlist', 'watching', 'watched'],
    'all',
  )
  const legacyQueue = search.view === undefined && status === 'watchlist'
  return {
    view: legacyQueue
      ? 'queue'
      : oneOf<CatalogView>(search.view, CATALOG_VIEWS, 'library'),
    type: oneOf<MediaTypeFilter>(search.type, ['all', 'movie', 'tv'], 'all'),
    status: legacyQueue ? 'all' : status,
    favorites: oneOf<FavoriteFilter>(
      search.favorites,
      ['all', 'favorites'],
      'all',
    ),
    scope: oneOf<ScopeFilter>(
      search.scope,
      ['all', 'shared', 'personal'],
      'all',
    ),
    query: typeof search.query === 'string' ? search.query : '',
  }
}

/**
 * The scope narrows to one queue's pending titles. It combines with «Todos»
 * and «Pendientes»; with «Viendo», «Vistos» or «Sin estado» it is inert,
 * because those titles are in no queue.
 */
export function scopeFilterApplies(filters: CatalogFilters): boolean {
  return (
    filters.scope !== 'all' &&
    (filters.status === 'all' || filters.status === 'watchlist')
  )
}

export function hasActiveFilters(filters: CatalogFilters): boolean {
  return (
    filters.type !== 'all' ||
    filters.status !== 'all' ||
    filters.favorites !== 'all' ||
    scopeFilterApplies(filters) ||
    filters.query.trim() !== ''
  )
}

/**
 * Names a title can be found by. `original_title` may be missing on a
 * database that has not run its migration yet, hence the `?? null`.
 */
function searchableNames(item: CatalogItem): Array<string | null> {
  return [item.title.title, item.title.original_title ?? null]
}

/** Relevance of a catalog item for a prepared query (0 = no match). */
export function catalogQueryScore(
  item: CatalogItem,
  prepared: PreparedQuery,
): number {
  return scoreNames(prepared, searchableNames(item))
}

export function matchesCatalogQuery(item: CatalogItem, query: string): boolean {
  const prepared = prepareQuery(query)
  if (!prepared.normalized) return true
  return catalogQueryScore(item, prepared) > 0
}

/**
 * Sorts search hits by relevance, keeping the incoming order between equally
 * relevant titles. Only for views whose order is not meaningful in itself:
 * a queue keeps its priority order while searching, and «Recientes» keeps its
 * dates.
 */
export function rankByQuery(
  items: CatalogItem[],
  query: string,
): CatalogItem[] {
  const prepared = prepareQuery(query)
  if (!prepared.normalized) return items
  return items
    .map((item, index) => ({
      item,
      index,
      score: catalogQueryScore(item, prepared),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item)
}

export function matchesCatalogFilters(
  item: CatalogItem,
  filters: CatalogFilters,
): boolean {
  if (filters.type !== 'all' && item.title.media_type !== filters.type) {
    return false
  }
  if (scopeFilterApplies(filters) && filters.scope !== 'all') {
    // When a queue is selected it owns the meaning of «Pendientes»: the
    // household queue also holds whatever the partner has pending as shared,
    // which the plain own-status check below would hide.
    if (!isPendingInScope(item, filters.scope)) return false
  } else if (filters.status !== 'all') {
    if (filters.status === 'none') {
      if (item.ownStatus !== null) return false
    } else if (item.ownStatus !== filters.status) {
      return false
    }
  }
  if (filters.favorites === 'favorites' && !item.ownFavorite) {
    return false
  }
  return matchesCatalogQuery(item, filters.query)
}

/** Applies filters preserving the underlying catalog order. */
export function filterCatalog(
  items: CatalogItem[],
  filters: CatalogFilters,
): CatalogItem[] {
  return items.filter((item) => matchesCatalogFilters(item, filters))
}

export function countLabelOf(
  items: CatalogItem[],
  filters: CatalogFilters,
): string {
  const count = items.length
  if (count === 0) return '0 títulos'

  // Base noun with gender for Spanish concordance.
  const noun =
    filters.type === 'movie'
      ? count === 1
        ? 'película'
        : 'películas'
      : filters.type === 'tv'
        ? count === 1
          ? 'serie'
          : 'series'
        : count === 1
          ? 'título'
          : 'títulos'

  const feminine = filters.type !== 'all'
  const parts: string[] = [noun]

  if (filters.favorites === 'favorites') {
    parts.push(
      feminine
        ? count === 1
          ? 'favorita'
          : 'favoritas'
        : count === 1
          ? 'favorito'
          : 'favoritos',
    )
  }

  if (filters.status !== 'all') {
    const statusWord =
      filters.status === 'none'
        ? 'sin estado'
        : filters.status === 'watching'
          ? 'en curso'
          : filters.status === 'watched'
            ? feminine
              ? count === 1
                ? 'vista'
                : 'vistas'
              : count === 1
                ? 'visto'
                : 'vistos'
            : count === 1
              ? 'pendiente'
              : 'pendientes'
    parts.push(statusWord)
  }

  if (scopeFilterApplies(filters)) {
    parts.push(filters.scope === 'shared' ? 'del hogar' : 'solo para mí')
  }

  return `${count} ${parts.join(' ')}`
}
