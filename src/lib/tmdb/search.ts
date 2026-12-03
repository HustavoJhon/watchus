import { tmdbGet } from './client'
import { fetchGenreNames } from './genres'
import {
  mapMovieToCandidate,
  mapMultiToCandidate,
  mapTvToCandidate,
} from './mapper'
import type { TitleCandidate } from './mapper'
import type { TmdbSearchPageResponse } from './types'
import { prepareQuery, scoreNames } from '@/lib/search-text'

export type SearchMediaType = 'movie' | 'tv' | 'all'

export interface TitleSearchResult {
  candidates: TitleCandidate[]
  page: number
  totalPages: number
}

const searchEndpoint: Record<SearchMediaType, string> = {
  movie: '/search/movie',
  tv: '/search/tv',
  all: '/search/multi',
}

function mapResults(
  rawResults: TmdbSearchPageResponse['results'],
  mediaType: SearchMediaType,
  genres: ReadonlyMap<number, string>,
): TitleCandidate[] {
  return rawResults.flatMap((result) => {
    if (mediaType === 'movie') {
      return [mapMovieToCandidate(result, genres)]
    }
    if (mediaType === 'tv') {
      return [mapTvToCandidate(result, genres)]
    }
    const candidate = mapMultiToCandidate(result, genres)
    return candidate ? [candidate] : []
  })
}

/**
 * Brings literal matches forward without throwing away TMDB's own ordering.
 *
 * TMDB ranks by popularity as much as by text, so «dark» can list a popular
 * film that merely mentions the word before the series called exactly «Dark».
 * Results are split in three tiers (exact/prefix match on the translated or
 * original title, any word match, the rest) and keep TMDB's order inside each
 * tier. Duplicated entries (same TMDB id and type) are dropped.
 */
export function rankCandidates(
  query: string,
  candidates: TitleCandidate[],
): TitleCandidate[] {
  const prepared = prepareQuery(query)
  const seen = new Set<string>()
  const unique = candidates.filter((candidate) => {
    const key = `${candidate.tmdbId}:${candidate.mediaType}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (!prepared.normalized) return unique
  const tierOf = (candidate: TitleCandidate) => {
    const score = scoreNames(prepared, [
      candidate.title,
      candidate.originalTitle,
    ])
    if (score >= 90) return 2
    if (score > 0) return 1
    return 0
  }
  return unique
    .map((candidate, index) => ({ candidate, index, tier: tierOf(candidate) }))
    .sort((a, b) => b.tier - a.tier || a.index - b.index)
    .map(({ candidate }) => candidate)
}

/**
 * Searches TMDB for a query. Results are normalized into `TitleCandidate`s
 * with Spanish genre names resolved from the cached genre lists, then ranked
 * by `rankCandidates`. `signal` cancels the request when it is superseded.
 */
export async function searchTitles(
  query: string,
  options: {
    page?: number
    mediaType?: SearchMediaType
    signal?: AbortSignal
  } = {},
): Promise<TitleSearchResult> {
  const trimmed = query.trim()
  if (!trimmed) {
    return { candidates: [], page: 1, totalPages: 0 }
  }

  const mediaType = options.mediaType ?? 'all'
  const [genres, page] = await Promise.all([
    fetchGenreNames(),
    tmdbGet<TmdbSearchPageResponse>(
      searchEndpoint[mediaType],
      {
        query: trimmed,
        page: options.page ?? 1,
        include_adult: 'false',
      },
      { signal: options.signal },
    ),
  ])

  return {
    candidates: rankCandidates(
      trimmed,
      mapResults(page.results ?? [], mediaType, genres),
    ),
    page: page.page,
    totalPages: page.total_pages,
  }
}
