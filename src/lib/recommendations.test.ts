import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  explainReason,
  fetchRecommendationRound,
  rankSeeds,
  rankSuggestions,
  fetchPopularRound,
  recommendationsView,
  seedsForRound,
  tmdbKeyOf,
  visibleSuggestions,
} from '@/lib/recommendations'
import type { Reason, Seed, Signal } from '@/lib/recommendations'
import { resetGenreNamesCache } from '@/lib/tmdb/genres'
import type { TmdbMovieResult } from '@/lib/tmdb/types'
import { makeItem, makeParticipation, makeTitle } from '@/lib/testing'

function raw(id: number, overrides: Partial<TmdbMovieResult> = {}) {
  return {
    id,
    title: `Peli ${id}`,
    poster_path: `/p${id}.jpg`,
    vote_average: 7,
    vote_count: 500,
    genre_ids: [18],
    release_date: '2020-01-01',
    ...overrides,
  } satisfies TmdbMovieResult
}

describe('rankSeeds', () => {
  const hogarLiked = makeItem({
    title: makeTitle({ id: 'a', tmdb_id: 1, media_type: 'movie', title: 'A' }),
    sharedPosition: 1,
    partnerRating: 5,
  })
  const hogarPlain = makeItem({
    title: makeTitle({ id: 'b', tmdb_id: 2, media_type: 'movie', title: 'B' }),
    sharedPosition: 2,
  })
  const hogarDisliked = makeItem({
    title: makeTitle({ id: 'c', tmdb_id: 3, media_type: 'movie', title: 'C' }),
    ownShared: makeParticipation({ status: 'watched' }),
    ownRating: 1,
  })
  const mineOnly = makeItem({
    title: makeTitle({ id: 'd', tmdb_id: 4, media_type: 'movie', title: 'D' }),
    personalPosition: 1,
    ownPersonal: makeParticipation(),
  })
  const hogarSeries = makeItem({
    title: makeTitle({ id: 'e', tmdb_id: 5, media_type: 'tv', title: 'E' }),
    sharedPosition: 3,
  })
  const all = [hogarPlain, hogarLiked, hogarDisliked, mineOnly, hogarSeries]

  it('uses Hogar for «Para ustedes», liked titles first, no dislikes', () => {
    expect(rankSeeds(all, 'shared', 'movie').map((s) => s.title)).toEqual([
      'A',
      'B',
    ])
  })

  it('uses only the viewer own list for «Para mí»', () => {
    expect(rankSeeds(all, 'personal', 'movie').map((s) => s.title)).toEqual([
      'D',
    ])
  })

  it('keeps movies and series apart', () => {
    expect(rankSeeds(all, 'shared', 'tv').map((s) => s.title)).toEqual(['E'])
  })
})

describe('seedsForRound', () => {
  const seeds: Seed[] = [1, 2, 3, 4, 5, 6].map((n) => ({
    tmdbId: n,
    title: `S${n}`,
    weight: 1,
  }))

  it('moves the window every round and wraps around', () => {
    expect(seedsForRound(seeds, 0, 4).map((s) => s.tmdbId)).toEqual([
      1, 2, 3, 4,
    ])
    expect(seedsForRound(seeds, 1, 4).map((s) => s.tmdbId)).toEqual([
      5, 6, 1, 2,
    ])
  })

  it('uses every seed when there are few', () => {
    expect(seedsForRound(seeds.slice(0, 2), 3)).toHaveLength(2)
  })
})

describe('rankSuggestions', () => {
  const genres = new Map([[18, 'Drama']])

  it('merges a title found by several seeds and names them', () => {
    const signals: Signal[] = [
      { raw: raw(10), score: 1, reason: { kind: 'similar', seeds: ['A'] } },
      { raw: raw(10), score: 1, reason: { kind: 'similar', seeds: ['B'] } },
      { raw: raw(11), score: 1.5, reason: { kind: 'similar', seeds: ['A'] } },
    ]
    const ranked = rankSuggestions(signals, 'movie', genres, new Set())
    expect(ranked.map((s) => s.candidate.tmdbId)).toEqual([10, 11])
    expect(ranked[0].reason).toEqual({ kind: 'similar', seeds: ['A', 'B'] })
    expect(ranked[0].candidate.genres).toEqual(['Drama'])
  })

  it('excludes saved titles and noise, and never repeats a title', () => {
    const signals: Signal[] = [
      { raw: raw(20), score: 3, reason: { kind: 'taste', genre: null } },
      {
        raw: raw(21, { poster_path: null }),
        score: 3,
        reason: { kind: 'taste', genre: null },
      },
      {
        raw: raw(22, { vote_count: 2 }),
        score: 3,
        reason: { kind: 'taste', genre: null },
      },
      { raw: raw(23), score: 1, reason: { kind: 'taste', genre: null } },
      { raw: raw(23), score: 1, reason: { kind: 'taste', genre: null } },
    ]
    const ranked = rankSuggestions(
      signals,
      'movie',
      genres,
      new Set([tmdbKeyOf(20, 'movie')]),
    )
    expect(ranked.map((s) => s.candidate.tmdbId)).toEqual([23])
  })

  it('prefers the saga as explanation', () => {
    const ranked = rankSuggestions(
      [
        { raw: raw(30), score: 1, reason: { kind: 'similar', seeds: ['A'] } },
        {
          raw: raw(30),
          score: 2.5,
          reason: { kind: 'collection', name: 'Dune' },
        },
      ],
      'movie',
      genres,
      new Set(),
    )
    expect(ranked[0].reason).toEqual({ kind: 'collection', name: 'Dune' })
  })
})

describe('explainReason', () => {
  it('speaks to the couple or to the viewer', () => {
    const similar: Reason = { kind: 'similar', seeds: ['Dark', '1899', 'X'] }
    expect(explainReason(similar, 'shared')).toBe(
      'Porque tenéis «Dark» y «1899»',
    )
    expect(
      explainReason({ kind: 'similar', seeds: ['Dark'] }, 'personal'),
    ).toBe('Porque tienes «Dark»')
    expect(explainReason({ kind: 'taste', genre: 'Drama' }, 'shared')).toBe(
      'Por vuestro gusto por drama',
    )
    expect(explainReason({ kind: 'taste', genre: null }, 'personal')).toBe(
      'Encaja con tu lista',
    )
    expect(
      explainReason(
        { kind: 'director', name: 'Denis Villeneuve', seed: 'Arrival' },
        'shared',
      ),
    ).toBe('De Denis Villeneuve, como «Arrival»')
  })
})

describe('recommendationsView', () => {
  const base = {
    isLoading: false,
    isError: false,
    visibleCount: 0,
  }
  it('maps every state', () => {
    expect(recommendationsView({ ...base, isLoading: true })).toBe('loading')
    expect(recommendationsView({ ...base, isError: true })).toBe('error')
    expect(recommendationsView(base)).toBe('empty')
    expect(recommendationsView({ ...base, visibleCount: 4 })).toBe('ready')
    // Results already on screen stay while another round loads or fails.
    expect(
      recommendationsView({ ...base, visibleCount: 4, isError: true }),
    ).toBe('ready')
  })
})

describe('visibleSuggestions', () => {
  it('deduplicates across rounds and drops titles saved meanwhile', () => {
    const genres = new Map<number, string>()
    const round = (ids: number[]) => ({
      seeds: [],
      suggestions: rankSuggestions(
        ids.map((id) => ({
          raw: raw(id),
          score: 1,
          reason: { kind: 'taste', genre: null },
        })),
        'movie',
        genres,
        new Set(),
      ),
    })
    const visible = visibleSuggestions(
      [round([1, 2]), round([2, 3])],
      new Set([tmdbKeyOf(1, 'movie')]),
      'movie',
    )
    expect(visible.map((s) => s.candidate.tmdbId)).toEqual([2, 3])
  })
})

describe('fetchRecommendationRound', () => {
  function json(payload: unknown): Response {
    return {
      ok: true,
      status: 200,
      json: () => Promise.resolve(payload),
    } as unknown as Response
  }

  beforeEach(() => {
    vi.stubEnv('VITE_TMDB_API_KEY', 'secret')
    resetGenreNamesCache()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    resetGenreNamesCache()
  })

  it('combines seeds, saga, director and taste, excluding the catalog', async () => {
    const fetchMock = vi.fn((input: string) => {
      const url = new URL(input)
      const path = url.pathname.replace('/3', '')
      if (path === '/movie/1') {
        return Promise.resolve(
          json({
            id: 1,
            genres: [{ id: 878, name: 'Ciencia ficción' }],
            belongs_to_collection: { id: 99, name: 'Dune' },
            keywords: { keywords: [{ id: 5, name: 'desert' }] },
            credits: { crew: [{ id: 7, name: 'Denis', job: 'Director' }] },
            recommendations: { results: [raw(100), raw(101)] },
          }),
        )
      }
      if (path === '/movie/2') return Promise.reject(new Error('down'))
      if (path === '/collection/99') {
        return Promise.resolve(json({ id: 99, parts: [raw(1), raw(200)] }))
      }
      if (path === '/discover/movie' && url.searchParams.get('with_crew')) {
        return Promise.resolve(
          json({ page: 1, total_pages: 1, results: [raw(300)] }),
        )
      }
      if (path === '/discover/movie') {
        expect(url.searchParams.get('with_genres')).toBe('878')
        expect(url.searchParams.get('with_keywords')).toBe('5')
        return Promise.resolve(
          json({ page: 1, total_pages: 1, results: [raw(400)] }),
        )
      }
      if (path.startsWith('/genre/')) {
        return Promise.resolve(
          json({ genres: [{ id: 878, name: 'Ciencia ficción' }] }),
        )
      }
      return Promise.reject(new Error(`unexpected ${path}`))
    })
    vi.stubGlobal('fetch', fetchMock)

    const round = await fetchRecommendationRound(
      [
        { tmdbId: 1, title: 'Dune', weight: 3 },
        { tmdbId: 2, title: 'Arrival', weight: 1 },
      ],
      'movie',
      0,
      // The seed itself and one recommendation are already saved.
      new Set([tmdbKeyOf(1, 'movie'), tmdbKeyOf(101, 'movie')]),
    )

    const byId = new Map(
      round.suggestions.map((s) => [s.candidate.tmdbId, s.reason]),
    )
    expect([...byId.keys()].sort()).toEqual([100, 200, 300, 400])
    expect(byId.get(100)).toEqual({ kind: 'similar', seeds: ['Dune'] })
    expect(byId.get(200)).toEqual({ kind: 'collection', name: 'Dune' })
    expect(byId.get(300)).toMatchObject({ kind: 'director', name: 'Denis' })
    expect(byId.get(400)).toEqual({ kind: 'taste', genre: 'Ciencia ficción' })
  })

  it('fails only when every seed fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    )
    await expect(
      fetchRecommendationRound(
        [{ tmdbId: 1, title: 'X', weight: 1 }],
        'tv',
        0,
        new Set(),
      ),
    ).rejects.toBeTruthy()
  })

  it('offers what is popular, minus the catalog, page by page', async () => {
    const fetchMock = vi.fn((input: string) => {
      const url = new URL(input)
      if (url.pathname === '/3/trending/tv/week') {
        expect(url.searchParams.get('page')).toBe('3')
        return Promise.resolve(
          json({ page: 3, total_pages: 9, results: [raw(1), raw(2)] }),
        )
      }
      // Without genre names the suggestions still arrive.
      return Promise.reject(new Error('down'))
    })
    vi.stubGlobal('fetch', fetchMock)
    const round = await fetchPopularRound(
      'tv',
      2,
      new Set([tmdbKeyOf(1, 'tv')]),
    )
    expect(round.suggestions.map((s) => s.candidate.tmdbId)).toEqual([2])
    expect(explainReason(round.suggestions[0].reason, 'personal')).toBe(
      'Popular esta semana',
    )
  })

  it('asks nothing without seeds', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchRecommendationRound([], 'movie', 0, new Set())).toEqual({
      suggestions: [],
      seeds: [],
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
