import type { WatchScope } from '@/lib/catalog'

/**
 * The two lists of the app, as they appear in the URL. Hogar is the shared
 * household queue (`scope = 'shared'`) and Para mí the viewer's private one
 * (`scope = 'personal'`).
 */
export type ListSlug = 'hogar' | 'para-mi'

export const LIST_SLUGS: ListSlug[] = ['hogar', 'para-mi']

export function isListSlug(value: unknown): value is ListSlug {
  return value === 'hogar' || value === 'para-mi'
}

export function scopeOfList(slug: ListSlug): WatchScope {
  return slug === 'hogar' ? 'shared' : 'personal'
}

export function listOfScope(scope: WatchScope): ListSlug {
  return scope === 'shared' ? 'hogar' : 'para-mi'
}

/** Name of a list as shown in navigation, headers and actions. */
export function listName(scope: WatchScope): string {
  return scope === 'shared' ? 'Hogar' : 'Para mí'
}

export type ListTypeFilter = 'all' | 'movie' | 'tv'

/** Search params of a list page: local text filter and media type. */
export interface ListSearch {
  q: string
  type: ListTypeFilter
}

export function parseListSearch(search: Record<string, unknown>): ListSearch {
  return {
    q: typeof search.q === 'string' ? search.q : '',
    type: search.type === 'movie' || search.type === 'tv' ? search.type : 'all',
  }
}

export function listSearch(patch: Partial<ListSearch> = {}): ListSearch {
  return { q: '', type: 'all', ...patch }
}
