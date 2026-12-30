import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetGenreNamesCache } from '@/lib/tmdb/genres'
import {
  fetchTonightRound,
  getWatchTonightCandidates,
  rankPending,
  recentlyWatched,
  rotateDaily,
  tonightMessage,
} from '@/lib/watch'
import { makeItem, makeParticipation, makeTitle } from '@/lib/testing'

const bothPending = makeItem({
  title: makeTitle({ tmdb_id: 1 }),
  sharedPosition: 2,
  ownShared: makeParticipation(),
  partnerShared: makeParticipation(),
})
const ownWatched = makeItem({
  title: makeTitle({ tmdb_id: 5 }),
  sharedPosition: 1,
  ownShared: makeParticipation({ status: 'watched' }),
  partnerShared: makeParticipation(),
})
const partnerWatched = makeItem({
  title: makeTitle({ tmdb_id: 3 }),
  sharedPosition: 3,
  ownShared: makeParticipation(),
  partnerShared: makeParticipation({ status: 'watched' }),
})
const bothWatched = makeItem({
  title: makeTitle({ tmdb_id: 4 }),
  ownShared: makeParticipation({ status: 'watched' }),
  partnerShared: makeParticipation({ status: 'watched' }),
})
const onlyMine = makeItem({
  title: makeTitle({ tmdb_id: 2 }),
  personalPosition: 1,
  ownPersonal: makeParticipation(),
})
const unwatched = makeItem({ title: makeTitle({ tmdb_id: 6 }) })

describe('getWatchTonightCandidates', () => {
  it('prefers Hogar titles nobody has finished', () => {
    expect(
      getWatchTonightCandidates([ownWatched, bothPending, partnerWatched]),
    ).toEqual([bothPending])
  })

  it('falls back to anything still in Hogar, in list order', () => {
    expect(getWatchTonightCandidates([partnerWatched, ownWatched])).toEqual([
      ownWatched,
      partnerWatched,
    ])
  })

  it('excludes titles both finished (they left Hogar)', () => {
    expect(getWatchTonightCandidates([bothWatched, bothPending])).toEqual([
      bothPending,
    ])
  })

  it('uses the viewer own Para mí when Hogar is empty', () => {
    expect(getWatchTonightCandidates([onlyMine, bothWatched])).toEqual([
      onlyMine,
    ])
  })

  it('ignores titles outside both lists', () => {
    expect(getWatchTonightCandidates([unwatched, bothWatched])).toEqual([])
  })
})

const NOW = new Date('2026-12-30T12:00:00.000Z')

function watched(title: string, completedAt: string, extra = {}) {
  return makeItem({
    title: makeTitle({ title, genres: ['Drama'] }),
    ownPersonal: makeParticipation({ status: 'watched', completedAt }),
    ...extra,
  })
}

describe('recentlyWatched', () => {
  const old = watched('Vieja', '2026-11-01T00:00:00.000Z')
  const monday = watched('Lunes', '2026-12-28T00:00:00.000Z')

  it('takes the last 7 days, newest first, partner in Hogar included', () => {
    const byPartner = makeItem({
      partnerShared: makeParticipation({
        status: 'watched',
        completedAt: '2026-12-29T00:00:00.000Z',
      }),
    })
    expect(recentlyWatched([old, monday, byPartner], undefined, NOW)).toEqual({
      items: [byPartner, monday],
      thisWeek: true,
    })
  })

  it('counts a series by its last episode', () => {
    const series = makeItem({
      ownShared: makeParticipation({ status: 'watching' }),
    })
    const progress = new Map([
      [
        series.title.id,
        {
          ownShared: null,
          ownPersonal: null,
          partnerShared: null,
          lastWatchedAt: '2026-12-29T00:00:00.000Z',
        },
      ],
    ])
    expect(recentlyWatched([series], undefined, NOW).thisWeek).toBe(false)
    expect(recentlyWatched([series], progress, NOW).thisWeek).toBe(true)
  })

  it('falls back to the latest, ignoring disliked and pending titles', () => {
    const disliked = watched('Mala', '2026-12-29T00:00:00.000Z', {
      ownRating: 1,
    })
    expect(recentlyWatched([old, disliked, onlyMine], undefined, NOW)).toEqual({
      items: [old],
      thisWeek: false,
    })
  })
})

describe('rankPending', () => {
  it('puts what shares genres with the week first and says why', () => {
    const first = makeItem({
      title: makeTitle({ genres: ['Comedia'] }),
      personalPosition: 1,
    })
    const second = makeItem({
      title: makeTitle({ genres: ['Drama'] }),
      personalPosition: 2,
    })
    const picks = rankPending(
      [first, second],
      [watched('Dark', '2026-12-29T00:00:00.000Z')],
    )
    expect(picks.map((pick) => pick.item)).toEqual([second, first])
    expect(picks.map((pick) => pick.reason)).toEqual([
      'Comparte drama con «Dark»',
      'Es la #1 de Para mí',
    ])
  })

  it('keeps the list order without history', () => {
    expect(
      rankPending([partnerWatched, ownWatched], []).map((pick) => pick.item),
    ).toEqual([ownWatched, partnerWatched])
  })
})

describe('tonightMessage', () => {
  const items = [watched('Dark', ''), watched('1899', '')]
  it('names what it is based on, or admits it knows nothing yet', () => {
    expect(tonightMessage('week', { items, thisWeek: true })).toContain(
      '«Dark» y «1899»',
    )
    expect(tonightMessage('week', { items, thisWeek: false })).toContain(
      'no hay nada marcado',
    )
    expect(tonightMessage('different', { items, thisWeek: true })).toContain(
      'mucho de drama',
    )
    expect(
      tonightMessage('different', { items: [], thisWeek: false }),
    ).toContain('no conozco tus gustos')
  })
})

describe('rotateDaily', () => {
  it('changes the first of the best few each day and loses nothing', () => {
    const list = [1, 2, 3, 4, 5, 6]
    const today = rotateDaily(list, new Date(2026, 11, 30))
    const tomorrow = rotateDaily(list, new Date(2026, 11, 31))
    expect(today[0]).not.toBe(tomorrow[0])
    expect([...today].sort()).toEqual(list)
    expect(today[5]).toBe(6)
    expect(rotateDaily([1])).toEqual([1])
  })
})

describe('fetchTonightRound', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_TMDB_API_KEY', 'secret')
    resetGenreNamesCache()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    resetGenreNamesCache()
  })

  const raw = (id: number, genre = 35) => ({
    id,
    title: `T${id}`,
    poster_path: '/p.jpg',
    vote_count: 500,
    vote_average: 8,
    genre_ids: [genre],
  })

  function stub(results: Record<string, unknown[]>) {
    const urls: URL[] = []
    vi.stubGlobal('fetch', (input: string) => {
      const url = new URL(input)
      urls.push(url)
      const path = url.pathname.replace('/3', '')
      if (path.startsWith('/genre/')) {
        return Promise.resolve(
          Response.json({
            genres: [
              { id: 18, name: 'Drama' },
              { id: 35, name: 'Comedia' },
            ],
          }),
        )
      }
      return path in results
        ? Promise.resolve(Response.json({ results: results[path] }))
        : Promise.reject(new Error('down'))
    })
    return urls
  }

  it('avoids the genres watched lately', async () => {
    const urls = stub({
      '/discover/movie': [raw(1), raw(2, 18)],
      '/discover/tv': [raw(3)],
    })
    const round = await fetchTonightRound('different', [watched('A', '')], 0)
    expect(round.map((s) => s.candidate.tmdbId)).toEqual([1, 3])
    expect(
      urls
        .find((url) => url.pathname.endsWith('/discover/movie'))
        ?.searchParams.get('without_genres'),
    ).toBe('18')
  })

  it('starts a new user with what is popular, even if one type fails', async () => {
    stub({ '/trending/tv/week': [raw(9)] })
    const round = await fetchTonightRound('different', [], 0)
    expect(round.map((s) => s.candidate.mediaType)).toEqual(['tv'])
  })

  it('fails when nothing answers', async () => {
    stub({})
    await expect(fetchTonightRound('week', [], 0)).rejects.toBeTruthy()
  })
})
