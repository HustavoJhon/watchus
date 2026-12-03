import { addedAtOf } from '@/lib/catalog'
import type { CatalogItem } from '@/lib/catalog'
import {
  isInPersonalWatchlist,
  isInSharedWatchlist,
  watchlistScopeLabel,
} from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'

/**
 * «Incorporaciones recientes»: when the household added each title.
 *
 * Deliberately independent from queue priority. The date comes from
 * `addedAtOf` (the household's own state rows), never from a queue position,
 * and nothing here reorders a queue.
 */

/** A title counts as «nuevo» for this many days after it was added. */
export const NEW_TITLE_WINDOW_DAYS = 3

const DAY_MS = 24 * 60 * 60 * 1000

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** Whole calendar days between `iso` and `now` in local time (0 = today). */
export function daysAgo(iso: string, now: Date = new Date()): number {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return Number.POSITIVE_INFINITY
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS))
}

/** Newest incorporation first; ties broken by id so the order is stable. */
export function sortByAddedAt(items: CatalogItem[]): CatalogItem[] {
  return [...items].sort(
    (a, b) =>
      addedAtOf(b).localeCompare(addedAtOf(a)) ||
      a.title.id.localeCompare(b.title.id),
  )
}

export function isNewlyAdded(
  item: CatalogItem,
  now: Date = new Date(),
): boolean {
  return daysAgo(addedAtOf(item), now) < NEW_TITLE_WINDOW_DAYS
}

/** «Hoy», «Ayer», «Hace 3 días», «Hace 2 semanas», then a short date. */
export function addedLabel(iso: string, now: Date = new Date()): string {
  const days = daysAgo(iso, now)
  if (!Number.isFinite(days)) return ''
  if (days === 0) return 'Hoy'
  if (days === 1) return 'Ayer'
  if (days < 7) return `Hace ${days} días`
  if (days < 30) {
    const weeks = Math.floor(days / 7)
    return weeks === 1 ? 'Hace 1 semana' : `Hace ${weeks} semanas`
  }
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year:
      new Date(iso).getFullYear() === now.getFullYear() ? undefined : 'numeric',
  }).format(new Date(iso))
}

export type RecentBucket = 'today' | 'yesterday' | 'week' | 'month' | 'older'

const bucketLabels: Record<RecentBucket, string> = {
  today: 'Hoy',
  yesterday: 'Ayer',
  week: 'Esta semana',
  month: 'Este mes',
  older: 'Antes',
}

export function recentBucket(
  iso: string,
  now: Date = new Date(),
): RecentBucket {
  const days = daysAgo(iso, now)
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 7) return 'week'
  if (days < 30) return 'month'
  return 'older'
}

export interface RecentGroup {
  bucket: RecentBucket
  label: string
  items: CatalogItem[]
}

/**
 * Groups titles by how long ago they were added, newest first. Empty groups
 * are omitted; the input does not need to be sorted.
 */
export function groupRecent(
  items: CatalogItem[],
  now: Date = new Date(),
): RecentGroup[] {
  const groups: RecentGroup[] = []
  for (const item of sortByAddedAt(items)) {
    const bucket = recentBucket(addedAtOf(item), now)
    const last = groups[groups.length - 1]
    if (last?.bucket === bucket) {
      last.items.push(item)
    } else {
      groups.push({ bucket, label: bucketLabels[bucket], items: [item] })
    }
  }
  return groups
}

export interface QueueMembership {
  scope: WatchlistScope
  /** Null while the order row has not loaded yet. */
  position: number | null
}

/**
 * Every queue a title is in, with its place there. A title can be in both
 * (household and «solo para mí») and still appears once in the catalog.
 */
export function queueMemberships(item: CatalogItem): QueueMembership[] {
  const memberships: QueueMembership[] = []
  if (isInSharedWatchlist(item)) {
    memberships.push({ scope: 'shared', position: item.sharedPosition })
  }
  if (isInPersonalWatchlist(item)) {
    memberships.push({ scope: 'personal', position: item.personalPosition })
  }
  return memberships
}

/** Key that identifies a title the way TMDB and `titles` do. */
export function tmdbKey(tmdbId: number, mediaType: string): string {
  return `${tmdbId}:${mediaType}`
}

/**
 * Index of the catalog by TMDB identity, so a TMDB search result can be
 * recognized as «already ours» and offered a change of list instead of a
 * second add. (A second add could not duplicate anything anyway: the server
 * get-or-creates the title and the state row has a primary key.)
 */
export function indexByTmdb(items: CatalogItem[]): Map<string, CatalogItem> {
  return new Map(
    items.map((item) => [
      tmdbKey(item.title.tmdb_id, item.title.media_type),
      item,
    ]),
  )
}

const statusPlacement: Record<string, string> = {
  watching: 'Viendo',
  watched: 'Visto',
}

/**
 * Where a catalog title is, in a few words: its queues with positions, or its
 * state when it is in no queue. «Para el hogar #2 · Solo para mí #1», «Visto».
 */
export function placementLabel(item: CatalogItem): string {
  const memberships = queueMemberships(item)
  if (memberships.length > 0) {
    return memberships
      .map((membership) =>
        membership.position != null
          ? `${watchlistScopeLabel(membership.scope)} #${membership.position}`
          : watchlistScopeLabel(membership.scope),
      )
      .join(' · ')
  }
  return (item.ownStatus && statusPlacement[item.ownStatus]) ?? 'En tu catálogo'
}
