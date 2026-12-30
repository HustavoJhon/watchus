import type { CatalogItem, WatchScope } from '@/lib/catalog'
import { addedAtOf } from '@/lib/catalog'
import { tmdbGet } from '@/lib/tmdb/client'
import { fetchGenreNames } from '@/lib/tmdb/genres'
import { mapMovieToCandidate, mapTvToCandidate } from '@/lib/tmdb/mapper'
import type { TitleCandidate } from '@/lib/tmdb/mapper'
import type {
  TmdbCollectionResponse,
  TmdbMediaType,
  TmdbMovieResult,
  TmdbSearchPageResponse,
  TmdbSeedDetailResponse,
} from '@/lib/tmdb/types'

/**
 * Recommendations without any AI provider: TMDB signals around the titles a
 * list already has.
 *
 *   «Para ustedes» (`shared`)  seeds: what is or was in Hogar, with both
 *                              members' (shared) ratings.
 *   «Para mí»     (`personal`) seeds: the viewer's own Para mí. Never the
 *                              partner's private list (it is not even loaded).
 *
 * Each round takes a few seeds (rotating, so «Otras sugerencias» brings new
 * ones) and asks TMDB, per seed, for its details with recommendations,
 * keywords and credits appended (one request). On top of that: the rest of a
 * movie saga, other films by a seed's director, and a discover by the genres
 * and keywords the seeds share. Everything already in the catalog is
 * excluded, and so is anything shown before in the session.
 */
export type RecommendationContext = WatchScope

/** How many seeds one round asks TMDB about. */
export const SEEDS_PER_ROUND = 4

export interface Seed {
  tmdbId: number
  title: string
  weight: number
}

/**
 * The weight of a title as a seed: liked titles pull more than plain
 * additions, and titles actually watched more than ones only queued.
 */
export function seedWeight(
  item: CatalogItem,
  context: RecommendationContext,
): number {
  const ratings =
    context === 'shared'
      ? [item.ownRating, item.partnerRating]
      : [item.ownRating]
  const best = Math.max(0, ...ratings.map((rating) => rating ?? 0))
  const participations =
    context === 'shared'
      ? [item.ownShared, item.partnerShared]
      : [item.ownPersonal]
  const engaged = participations.some(
    (entry) => entry?.status === 'watching' || entry?.status === 'watched',
  )
  // A low rating means «not this»: such titles are not used as seeds at all.
  if (best > 0 && best <= 2) return 0
  return (
    1 +
    (best >= 4 ? 2 : best === 3 ? 0.5 : 0) +
    (engaged ? 1 : 0) +
    (item.ownFavorite ? 1 : 0)
  )
}

/** Whether a title belongs to the context's list, now or in the past. */
function inContext(item: CatalogItem, context: RecommendationContext): boolean {
  return context === 'shared'
    ? item.sharedPosition != null ||
        item.ownShared != null ||
        item.partnerShared != null
    : item.personalPosition != null || item.ownPersonal != null
}

/** Every possible seed of a context and media type, best first. */
export function rankSeeds(
  items: CatalogItem[],
  context: RecommendationContext,
  mediaType: TmdbMediaType,
): Seed[] {
  return items
    .filter(
      (item) => item.title.media_type === mediaType && inContext(item, context),
    )
    .map((item) => ({
      seed: {
        tmdbId: item.title.tmdb_id,
        title: item.title.title,
        weight: seedWeight(item, context),
      },
      added: addedAtOf(item),
    }))
    .filter(({ seed }) => seed.weight > 0)
    .sort(
      (a, b) =>
        b.seed.weight - a.seed.weight ||
        (a.added < b.added ? 1 : a.added > b.added ? -1 : 0),
    )
    .map(({ seed }) => seed)
}

/**
 * The seeds of one round: a window that moves over the ranked seeds, so each
 * round starts from different titles and wraps around when it runs out.
 */
export function seedsForRound(
  seeds: Seed[],
  round: number,
  count = SEEDS_PER_ROUND,
): Seed[] {
  if (seeds.length <= count) return seeds
  const start = (round * count) % seeds.length
  return Array.from(
    { length: count },
    (_, index) => seeds[(start + index) % seeds.length],
  )
}

export type Reason =
  | { kind: 'similar'; seeds: string[] }
  | { kind: 'collection'; name: string }
  | { kind: 'director'; name: string; seed: string }
  | { kind: 'taste'; genre: string | null }
  | { kind: 'popular' }
  | { kind: 'different' }

export interface Suggestion {
  candidate: TitleCandidate
  score: number
  reason: Reason
}

/** One TMDB result found through one signal, before merging. */
export interface Signal {
  raw: TmdbMovieResult
  score: number
  reason: Reason
}

const MIN_VOTES = 20

export function tmdbKeyOf(tmdbId: number, mediaType: string): string {
  return `${mediaType}:${tmdbId}`
}

/**
 * Merges every signal into one ranked list: a title found through several
 * seeds adds their scores (and its explanation names them), well-rated titles
 * get a small boost, and titles with no poster or almost no votes are left out
 * as noise. `excluded` holds the catalog and anything already shown.
 */
export function rankSuggestions(
  signals: Signal[],
  mediaType: TmdbMediaType,
  genres: ReadonlyMap<number, string>,
  excluded: ReadonlySet<string>,
): Suggestion[] {
  const merged = new Map<
    number,
    { raw: TmdbMovieResult; score: number; reasons: Reason[] }
  >()
  for (const signal of signals) {
    const { raw } = signal
    if (!raw.poster_path) continue
    if ((raw.vote_count ?? 0) < MIN_VOTES) continue
    if (excluded.has(tmdbKeyOf(raw.id, mediaType))) continue
    const entry = merged.get(raw.id) ?? { raw, score: 0, reasons: [] }
    entry.score += signal.score
    entry.reasons.push(signal.reason)
    merged.set(raw.id, entry)
  }

  const map = mediaType === 'movie' ? mapMovieToCandidate : mapTvToCandidate
  return [...merged.values()]
    .map(({ raw, score, reasons }) => ({
      candidate: map(raw, genres),
      score: score + (raw.vote_average ?? 0) * 0.15,
      reason: mainReason(reasons),
    }))
    .sort(
      (a, b) => b.score - a.score || a.candidate.tmdbId - b.candidate.tmdbId,
    )
}

/**
 * The reason worth showing: the most specific one (saga, then director), else
 * every seed that recommended it, else taste.
 */
function mainReason(reasons: Reason[]): Reason {
  const collection = reasons.find((reason) => reason.kind === 'collection')
  if (collection) return collection
  const similarSeeds = [
    ...new Set(
      reasons.flatMap((reason) =>
        reason.kind === 'similar' ? reason.seeds : [],
      ),
    ),
  ]
  if (similarSeeds.length > 0) return { kind: 'similar', seeds: similarSeeds }
  const director = reasons.find((reason) => reason.kind === 'director')
  if (director) return director
  return reasons[0]
}

/** «Porque tenéis «Dark» y «1899»», worded for the context. */
export function explainReason(
  reason: Reason,
  context: RecommendationContext,
): string {
  const plural = context === 'shared'
  switch (reason.kind) {
    case 'similar': {
      const names = reason.seeds.slice(0, 2).map((seed) => `«${seed}»`)
      const list =
        names.length === 2 ? `${names[0]} y ${names[1]}` : (names[0] ?? '')
      return `Porque ${plural ? 'tenéis' : 'tienes'} ${list}`
    }
    case 'collection':
      return `Completa la saga ${reason.name}`
    case 'director':
      return `De ${reason.name}, como «${reason.seed}»`
    case 'taste':
      return reason.genre
        ? `Por ${plural ? 'vuestro' : 'tu'} gusto por ${reason.genre.toLowerCase()}`
        : `Encaja con ${plural ? 'vuestra' : 'tu'} lista`
    case 'popular':
      return 'Popular esta semana'
    case 'different':
      return 'Muy bien valorada y distinta a lo último'
  }
}

function topIds(counts: Map<number, number>, limit: number): number[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, limit)
    .map(([id]) => id)
}

export interface RecommendationRound {
  suggestions: Suggestion[]
  /** Seeds used in this round (for «Porque…» and debugging). */
  seeds: Seed[]
}

/**
 * Asks TMDB for one round of suggestions. A seed that fails (removed from
 * TMDB, network hiccup) is skipped; the round only fails when every request
 * does.
 */
export async function fetchRecommendationRound(
  seeds: Seed[],
  mediaType: TmdbMediaType,
  round: number,
  excluded: ReadonlySet<string>,
): Promise<RecommendationRound> {
  const roundSeeds = seedsForRound(seeds, round)
  if (roundSeeds.length === 0) return { suggestions: [], seeds: [] }

  const settled = await Promise.allSettled(
    roundSeeds.map((seed) =>
      tmdbGet<TmdbSeedDetailResponse>(`/${mediaType}/${seed.tmdbId}`, {
        append_to_response: 'recommendations,keywords,credits',
      }),
    ),
  )

  const signals: Signal[] = []
  const genreCounts = new Map<number, number>()
  const keywordCounts = new Map<number, number>()
  let collection: { id: number; name: string } | null = null
  let director: { id: number; name: string; seed: string } | null = null
  let failures = 0

  settled.forEach((result, index) => {
    const seed = roundSeeds[index]
    if (result.status === 'rejected') {
      failures += 1
      return
    }
    const detail = result.value
    ;(detail.recommendations?.results ?? [])
      .slice(0, 20)
      .forEach((raw, rank) => {
        signals.push({
          raw,
          score: seed.weight * (1 - rank / 40),
          reason: { kind: 'similar', seeds: [seed.title] },
        })
      })
    for (const genre of detail.genres ?? []) {
      genreCounts.set(genre.id, (genreCounts.get(genre.id) ?? 0) + seed.weight)
    }
    const keywords = detail.keywords?.keywords ?? detail.keywords?.results ?? []
    for (const keyword of keywords.slice(0, 10)) {
      keywordCounts.set(
        keyword.id,
        (keywordCounts.get(keyword.id) ?? 0) + seed.weight,
      )
    }
    if (!collection && detail.belongs_to_collection?.id) {
      collection = {
        id: detail.belongs_to_collection.id,
        name: detail.belongs_to_collection.name ?? seed.title,
      }
    }
    const directorCredit = detail.credits?.crew?.find(
      (member) => member.job === 'Director' && member.id != null,
    )
    if (!director && mediaType === 'movie' && directorCredit?.id != null) {
      director = {
        id: directorCredit.id,
        name: directorCredit.name,
        seed: seed.title,
      }
    }
  })

  if (failures === roundSeeds.length) {
    // Surface the first error: the UI shows it with a retry.
    const first = settled.find((result) => result.status === 'rejected')
    throw (first as PromiseRejectedResult).reason
  }

  const extras: Array<Promise<void>> = []
  const saga = collection as { id: number; name: string } | null
  if (saga && mediaType === 'movie') {
    extras.push(
      tmdbGet<TmdbCollectionResponse>(`/collection/${saga.id}`).then(
        (response) => {
          for (const raw of response.parts ?? []) {
            signals.push({
              raw,
              score: 2.5,
              reason: { kind: 'collection', name: saga.name },
            })
          }
        },
      ),
    )
  }
  const filmmaker = director as {
    id: number
    name: string
    seed: string
  } | null
  if (filmmaker) {
    extras.push(
      tmdbGet<TmdbSearchPageResponse>('/discover/movie', {
        with_crew: filmmaker.id,
        sort_by: 'vote_count.desc',
        include_adult: 'false',
      }).then((response) => {
        for (const raw of (response.results ?? []).slice(0, 10)) {
          signals.push({
            raw,
            score: 1.5,
            reason: {
              kind: 'director',
              name: filmmaker.name,
              seed: filmmaker.seed,
            },
          })
        }
      }),
    )
  }
  const genresToUse = topIds(genreCounts, 2)
  const keywordsToUse = topIds(keywordCounts, 3)
  if (genresToUse.length > 0) {
    extras.push(
      tmdbGet<TmdbSearchPageResponse>(`/discover/${mediaType}`, {
        with_genres: genresToUse.join(','),
        ...(keywordsToUse.length > 0
          ? { with_keywords: keywordsToUse.join('|') }
          : {}),
        sort_by: 'popularity.desc',
        'vote_count.gte': 100,
        include_adult: 'false',
        page: (round % 5) + 1,
      }).then((response) => {
        for (const raw of (response.results ?? []).slice(0, 20)) {
          signals.push({
            raw,
            score: 0.8,
            reason: { kind: 'taste', genre: null },
          })
        }
      }),
    )
  }
  // Extras only enrich the round: if one fails, the seeds still answer.
  await Promise.allSettled(extras)

  const genres = await fetchGenreNames().catch(
    () => new Map<number, string>() as ReadonlyMap<number, string>,
  )
  const tasteGenre = genresToUse[0] != null ? genres.get(genresToUse[0]) : null
  for (const signal of signals) {
    if (signal.reason.kind === 'taste') {
      signal.reason = { kind: 'taste', genre: tasteGenre ?? null }
    }
  }

  return {
    suggestions: rankSuggestions(signals, mediaType, genres, excluded),
    seeds: roundSeeds,
  }
}

/**
 * What people are watching this week. The starting point for someone whose
 * lists are still empty, so there is nothing to grow suggestions from.
 */
export async function fetchPopularRound(
  mediaType: TmdbMediaType,
  round: number,
  excluded: ReadonlySet<string>,
): Promise<RecommendationRound> {
  const [genres, response] = await Promise.all([
    fetchGenreNames().catch(() => new Map<number, string>()),
    tmdbGet<TmdbSearchPageResponse>(`/trending/${mediaType}/week`, {
      page: round + 1,
    }),
  ])
  const signals = (response.results ?? []).map((raw, rank): Signal => ({
    raw,
    score: 1 - rank / 40,
    reason: { kind: 'popular' },
  }))
  return {
    suggestions: rankSuggestions(signals, mediaType, genres, excluded),
    seeds: [],
  }
}

/** What the recommendations panel should show. */
export type RecommendationsView = 'loading' | 'error' | 'empty' | 'ready'

export function recommendationsView(state: {
  isLoading: boolean
  isError: boolean
  visibleCount: number
}): RecommendationsView {
  if (state.visibleCount > 0) return 'ready'
  if (state.isLoading) return 'loading'
  if (state.isError) return 'error'
  return 'empty'
}

/**
 * Suggestions to show from every round fetched so far: each title once,
 * nothing already in the catalog (it may have been added a moment ago) and
 * nothing dismissed by «Otras sugerencias».
 */
export function visibleSuggestions(
  rounds: RecommendationRound[],
  excluded: ReadonlySet<string>,
  mediaType: TmdbMediaType,
): Suggestion[] {
  const seen = new Set<string>()
  const result: Suggestion[] = []
  for (const round of rounds) {
    for (const suggestion of round.suggestions) {
      const key = tmdbKeyOf(suggestion.candidate.tmdbId, mediaType)
      if (seen.has(key) || excluded.has(key)) continue
      seen.add(key)
      result.push(suggestion)
    }
  }
  return result
}
