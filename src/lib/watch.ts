import type { CatalogItem, Participation } from '@/lib/catalog'
import type { TitleProgress } from '@/lib/episode-progress'
import {
  explainReason,
  fetchPopularRound,
  fetchRecommendationRound,
  rankSuggestions,
  seedWeight,
} from '@/lib/recommendations'
import type { Reason, Seed, Suggestion } from '@/lib/recommendations'
import { tmdbGet } from '@/lib/tmdb/client'
import { fetchGenreNames } from '@/lib/tmdb/genres'
import type { TmdbMediaType, TmdbSearchPageResponse } from '@/lib/tmdb/types'
import { pendingInScope, watchlistScopeLabel } from '@/lib/watchlist'

/**
 * «¿Qué vemos hoy?»: a small assistant without any AI provider. It answers in
 * one of three ways, all explained to the user:
 *
 *   `week`      new titles close to what was watched lately
 *   `list`      something already pending, closest to that taste first
 *   `different` new titles outside the genres watched lately
 */
export type TonightMode = 'week' | 'list' | 'different'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000
/** Seeds per media type: enough signal without a burst of TMDB requests. */
const SEEDS_PER_TYPE = 3
const MEDIA_TYPES: TmdbMediaType[] = ['movie', 'tv']

export interface RecentlyWatched {
  /** Most recent first. */
  items: CatalogItem[]
  /** False when nothing was watched in 7 days and these are the latest ones. */
  thisWeek: boolean
}

/** When a participation last meant «we watched this», or null if it never did. */
function watchedAt(
  participation: Participation | null,
  lastEpisode: string | null,
): string | null {
  if (participation?.status === 'watched') {
    return participation.completedAt ?? participation.updatedAt
  }
  if (participation?.status !== 'watching') return null
  return lastEpisode && lastEpisode > participation.updatedAt
    ? lastEpisode
    : participation.updatedAt
}

/**
 * What was watched in the last 7 days (finished or in progress, by the viewer
 * or by their partner in Hogar), or the latest titles when the week was empty.
 * Titles rated 2 or less are left out: they are not a taste to follow.
 */
export function recentlyWatched(
  items: CatalogItem[],
  progress: Map<string, TitleProgress> | undefined,
  now: Date = new Date(),
): RecentlyWatched {
  const dated = items
    .flatMap((item) => {
      if (seedWeight(item, 'shared') === 0) return []
      const lastEpisode = progress?.get(item.title.id)?.lastWatchedAt ?? null
      const times = [
        watchedAt(item.ownShared, lastEpisode),
        watchedAt(item.ownPersonal, lastEpisode),
        watchedAt(item.partnerShared, null),
      ].flatMap((iso) => (iso ? [Date.parse(iso)] : []))
      return times.length > 0 ? [{ item, at: Math.max(...times) }] : []
    })
    .sort((a, b) => b.at - a.at)
  const week = dated.filter(({ at }) => at >= now.getTime() - WEEK_MS)
  return {
    items: (week.length > 0 ? week : dated.slice(0, SEEDS_PER_TYPE)).map(
      ({ item }) => item,
    ),
    thisWeek: week.length > 0,
  }
}

/** Genres of some titles, most repeated first. */
export function topGenres(items: CatalogItem[], limit = 2): string[] {
  const counts = new Map<string, number>()
  for (const genre of items.flatMap((item) => item.title.genres)) {
    counts.set(genre, (counts.get(genre) ?? 0) + 1)
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([genre]) => genre)
}

/**
 * Pending titles for tonight, in the lists' priority order:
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

export interface PendingPick {
  item: CatalogItem
  reason: string
}

/**
 * The pending candidates with the ones sharing most genres with what was
 * watched lately first; ties keep the order of the list.
 */
export function rankPending(
  items: CatalogItem[],
  recent: CatalogItem[],
): PendingPick[] {
  return getWatchTonightCandidates(items)
    .map((item) => {
      const others = recent.filter((seen) => seen.title.id !== item.title.id)
      const affinity = others
        .map((seen) => ({
          seen,
          shared: item.title.genres.filter((genre) =>
            seen.title.genres.includes(genre),
          ),
        }))
        .sort((a, b) => b.shared.length - a.shared.length)[0]
      const scope = item.sharedPosition != null ? 'shared' : 'personal'
      const position = item.sharedPosition ?? item.personalPosition
      return {
        item,
        score: affinity?.shared.length ?? 0,
        reason:
          affinity && affinity.shared.length > 0
            ? `Comparte ${joinNames(affinity.shared.slice(0, 2)).toLowerCase()} con «${affinity.seen.title.title}»`
            : `Es la #${position} de ${watchlistScopeLabel(scope)}`,
      }
    })
    .sort((a, b) => b.score - a.score)
    .map(({ item, reason }) => ({ item, reason }))
}

function joinNames(names: string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`
}

/** What the assistant says before its suggestion. */
export function tonightMessage(
  mode: TonightMode,
  recent: RecentlyWatched,
): string {
  if (mode === 'list') return 'De lo que ya hay pendiente, hoy elegiría esto:'
  if (recent.items.length === 0) {
    return 'Todavía no conozco tus gustos. Para empezar, algo que se está viendo mucho esta semana:'
  }
  if (mode === 'week') {
    const names = joinNames(
      recent.items.slice(0, 3).map((item) => `«${item.title.title}»`),
    )
    return recent.thisWeek
      ? `Por lo visto esta semana (${names}), hoy probaría con esto:`
      : `Esta semana no hay nada marcado como visto, así que parto de lo último: ${names}. Yo probaría con esto:`
  }
  const genres = topGenres(recent.items)
  return genres.length > 0
    ? `Últimamente hay mucho de ${joinNames(genres).toLowerCase()}. Para cambiar de aires:`
    : 'Para cambiar de aires:'
}

export function tonightReason(reason: Reason): string {
  return reason.kind === 'similar'
    ? `Se parece a ${joinNames(reason.seeds.slice(0, 2).map((seed) => `«${seed}»`))}`
    : explainReason(reason, 'personal')
}

/** Alternates movies and series, so neither hides the other. */
function interleave<T>(a: T[], b: T[]): T[] {
  return Array.from({ length: Math.max(a.length, b.length) }).flatMap(
    (_, index) => [...a.slice(index, index + 1), ...b.slice(index, index + 1)],
  )
}

/** Both media types at once; one failing leaves the other's suggestions. */
async function forBothTypes(
  fetchType: (mediaType: TmdbMediaType) => Promise<Suggestion[]>,
): Promise<Suggestion[]> {
  const settled = await Promise.allSettled(MEDIA_TYPES.map(fetchType))
  const lists = settled.map((result) =>
    result.status === 'fulfilled' ? result.value : [],
  )
  const failure = settled.find((result) => result.status === 'rejected')
  if (failure && lists.every((list) => list.length === 0)) throw failure.reason
  return interleave(lists[0], lists[1])
}

function seedsOf(items: CatalogItem[], mediaType: TmdbMediaType): Seed[] {
  return items
    .filter((item) => item.title.media_type === mediaType)
    .slice(0, SEEDS_PER_TYPE)
    .map((item) => ({
      tmdbId: item.title.tmdb_id,
      title: item.title.title,
      weight: seedWeight(item, 'shared'),
    }))
}

/** Well-rated titles outside the given genres. */
async function fetchOutsideGenres(
  mediaType: TmdbMediaType,
  avoid: string[],
  round: number,
): Promise<Suggestion[]> {
  const genres = await fetchGenreNames()
  const avoidIds = [...genres]
    .filter(([, name]) => avoid.includes(name))
    .map(([id]) => id)
  const response = await tmdbGet<TmdbSearchPageResponse>(
    `/discover/${mediaType}`,
    {
      without_genres: avoidIds.join(','),
      sort_by: 'popularity.desc',
      'vote_average.gte': 7,
      'vote_count.gte': 300,
      include_adult: 'false',
      page: round + 1,
    },
  )
  return rankSuggestions(
    (response.results ?? [])
      .filter((raw) => !raw.genre_ids?.some((id) => avoidIds.includes(id)))
      .map((raw, rank) => ({
        raw,
        score: 1 - rank / 40,
        reason: { kind: 'different' },
      })),
    mediaType,
    genres,
    new Set(),
  )
}

/** One round of new titles for `week` or `different`. */
export function fetchTonightRound(
  mode: Exclude<TonightMode, 'list'>,
  recent: CatalogItem[],
  round: number,
): Promise<Suggestion[]> {
  if (recent.length === 0) {
    return forBothTypes(
      async (type) =>
        (await fetchPopularRound(type, round, new Set())).suggestions,
    )
  }
  if (mode === 'different') {
    const avoid = topGenres(recent)
    return forBothTypes((type) => fetchOutsideGenres(type, avoid, round))
  }
  return forBothTypes(
    async (type) =>
      (
        await fetchRecommendationRound(
          seedsOf(recent, type),
          type,
          round,
          new Set(),
        )
      ).suggestions,
  )
}

/** Moves the start of the best few one place per day: a new pick each day. */
export function rotateDaily<T>(
  list: T[],
  now: Date = new Date(),
  top = 5,
): T[] {
  const size = Math.min(top, list.length)
  if (size < 2) return list
  const day = Math.floor(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000,
  )
  const start = day % size
  return [
    ...list.slice(start, size),
    ...list.slice(0, start),
    ...list.slice(size),
  ]
}
