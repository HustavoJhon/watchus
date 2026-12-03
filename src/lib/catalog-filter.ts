import type { CatalogItem } from '@/lib/catalog'
import { prepareQuery, scoreNames } from '@/lib/search-text'
import type { PreparedQuery } from '@/lib/search-text'

/** Media-type filter. */
export type MediaTypeFilter = 'all' | 'movie' | 'tv'

/**
 * In-memory filters for catalog titles: media type and a local text search
 * (translated or original title, ignoring case and accents, tolerant to small
 * typos). Used by the lists and by the «En vuestro catálogo» search results.
 * Filtering never changes the incoming order.
 */
export interface CatalogFilters {
  type: MediaTypeFilter
  query: string
}

export const DEFAULT_FILTERS: CatalogFilters = { type: 'all', query: '' }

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
 * What an old `/app/catalog` link asked for, so it can be redirected to the
 * right list: `scope=personal` meant the personal queue; the text and type
 * filters carry over. Everything else those links had (views, status,
 * favorites) no longer exists.
 */
export interface LegacyCatalogLink {
  scope: 'all' | 'shared' | 'personal'
  type: MediaTypeFilter
  query: string
}

export function parseCatalogSearch(
  search: Record<string, unknown>,
): LegacyCatalogLink {
  return {
    scope: oneOf(search.scope, ['all', 'shared', 'personal'] as const, 'all'),
    type: oneOf<MediaTypeFilter>(search.type, ['all', 'movie', 'tv'], 'all'),
    query: typeof search.query === 'string' ? search.query : '',
  }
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
 * relevant titles. Not for the lists: a list keeps its priority order while it
 * is filtered.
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
  return matchesCatalogQuery(item, filters.query)
}

/** Applies filters preserving the underlying order. */
export function filterCatalog(
  items: CatalogItem[],
  filters: CatalogFilters,
): CatalogItem[] {
  return items.filter((item) => matchesCatalogFilters(item, filters))
}
