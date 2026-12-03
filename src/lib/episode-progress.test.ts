import { describe, expect, it } from 'vitest'
import {
  airedCount,
  applyEpisodeChange,
  episodeLabel,
  indexProgress,
  isEpisodeAired,
  ownProgress,
  progressText,
  seriesProgress,
  withEpisodes,
} from '@/lib/episode-progress'
import type { ProgressSeasonRow, WatchedBySeason } from '@/lib/episode-progress'
import type { SeasonSummary } from '@/lib/tmdb/details'

const me = 'me'
const partner = 'partner'

function season(
  seasonNumber: number,
  episodeCount: number,
  airDate: string | null = '2020-01-01',
): SeasonSummary {
  return {
    id: seasonNumber,
    name: `T${seasonNumber}`,
    seasonNumber,
    episodeCount,
    airDate,
    posterPath: null,
  }
}

function watched(entries: Record<number, number[]>): WatchedBySeason {
  return new Map(
    Object.entries(entries).map(([s, list]) => [Number(s), new Set(list)]),
  )
}

const ended = {
  seasons: [season(0, 4), season(1, 3), season(2, 2)],
  lastAired: { seasonNumber: 2, episodeNumber: 2, airDate: '2021-01-01' },
  nextToAir: null,
  inProduction: false,
}

describe('airedCount', () => {
  it('never counts specials', () => {
    expect(airedCount(season(0, 4), null, '2026-01-01')).toBe(0)
  })

  it('caps the current season at the last aired episode', () => {
    const last = { seasonNumber: 3, episodeNumber: 4, airDate: null }
    expect(airedCount(season(2, 10), last, '2026-01-01')).toBe(10)
    expect(airedCount(season(3, 10), last, '2026-01-01')).toBe(4)
    expect(airedCount(season(4, 10), last, '2026-01-01')).toBe(0)
  })

  it('falls back to the season air date without a pointer', () => {
    expect(airedCount(season(1, 8, '2026-02-01'), null, '2026-01-01')).toBe(0)
    expect(airedCount(season(1, 8, null), null, '2026-01-01')).toBe(0)
    expect(airedCount(season(1, 8, '2025-02-01'), null, '2026-01-01')).toBe(8)
  })
})

describe('seriesProgress', () => {
  it('starts at the first episode with nothing watched', () => {
    const progress = seriesProgress(ended, null)
    expect(progress).toMatchObject({
      watched: 0,
      total: 5,
      percent: 0,
      next: { seasonNumber: 1, episodeNumber: 1 },
      complete: false,
    })
  })

  it('continues after the furthest watched episode, across seasons', () => {
    const progress = seriesProgress(ended, watched({ 1: [1, 2, 3] }))
    expect(progress.next).toEqual({ seasonNumber: 2, episodeNumber: 1 })
    expect(progress.percent).toBe(60)
  })

  it('goes back to the first gap when the furthest is the last aired', () => {
    const progress = seriesProgress(ended, watched({ 1: [1, 3], 2: [1, 2] }))
    expect(progress.next).toEqual({ seasonNumber: 1, episodeNumber: 2 })
  })

  it('ignores specials and unaired episodes in the percentage', () => {
    const progress = seriesProgress(
      ended,
      watched({ 0: [1, 2, 3, 4], 1: [1, 2, 3], 2: [1, 2, 3, 4] }),
    )
    expect(progress).toMatchObject({
      watched: 5,
      total: 5,
      percent: 100,
      complete: true,
      upToDate: false,
      next: null,
    })
  })

  it('is «al día» when everything aired is watched and more is coming', () => {
    const ongoing = {
      ...ended,
      lastAired: { seasonNumber: 2, episodeNumber: 1, airDate: null },
      nextToAir: { seasonNumber: 2, episodeNumber: 2, airDate: '2027-01-01' },
      inProduction: true,
    }
    const progress = seriesProgress(ongoing, watched({ 1: [1, 2, 3], 2: [1] }))
    expect(progress).toMatchObject({
      total: 4,
      complete: true,
      upToDate: true,
      next: null,
    })
  })

  it('rounds down so 100% only means everything', () => {
    const many = {
      seasons: [season(1, 200)],
      lastAired: null,
      nextToAir: null,
      inProduction: false,
    }
    const almost = watched({ 1: Array.from({ length: 199 }, (_, i) => i + 1) })
    expect(seriesProgress(many, almost, '2026-01-01').percent).toBe(99)
  })

  it('has nothing to show before the premiere', () => {
    const upcoming = {
      seasons: [season(1, 8, '2027-05-01')],
      lastAired: null,
      nextToAir: null,
      inProduction: true,
    }
    expect(seriesProgress(upcoming, null, '2026-12-03')).toMatchObject({
      total: 0,
      percent: 0,
      next: null,
      complete: false,
    })
  })
})

describe('indexProgress', () => {
  const row = (
    user_id: string,
    scope: 'shared' | 'personal',
    season_number: number,
    episodes: number[],
    last_watched_at = '2026-01-01T00:00:00Z',
  ): ProgressSeasonRow => ({
    user_id,
    title_id: 't',
    scope,
    season_number,
    episodes,
    last_watched_at,
  })

  it('separates each person and list', () => {
    const index = indexProgress(
      [
        row(me, 'shared', 1, [1, 2]),
        row(me, 'personal', 2, [1], '2026-02-01T00:00:00Z'),
        row(partner, 'shared', 1, [1]),
      ],
      me,
    )
    const progress = index.get('t')
    expect([...(ownProgress(progress, 'shared')?.get(1) ?? [])]).toEqual([1, 2])
    expect([...(ownProgress(progress, 'personal')?.get(2) ?? [])]).toEqual([1])
    expect([...(progress?.partnerShared?.get(1) ?? [])]).toEqual([1])
    expect(progress?.lastWatchedAt).toBe('2026-02-01T00:00:00Z')
  })

  it('never keeps a partner Para mí row', () => {
    const index = indexProgress([row(partner, 'personal', 1, [1])], me)
    expect(index.get('t')).toBeUndefined()
  })
})

describe('applyEpisodeChange (optimistic)', () => {
  const base: ProgressSeasonRow[] = [
    {
      user_id: me,
      title_id: 't',
      scope: 'shared',
      season_number: 1,
      episodes: [1],
      last_watched_at: null,
    },
    {
      user_id: partner,
      title_id: 't',
      scope: 'shared',
      season_number: 1,
      episodes: [1, 2],
      last_watched_at: null,
    },
  ]

  it('adds episodes to the viewer rows only, creating seasons as needed', () => {
    const next = applyEpisodeChange(
      base,
      me,
      't',
      'shared',
      [
        { id: 2, season: 1, episode: 2 },
        { id: 9, season: 2, episode: 1 },
      ],
      true,
      'now',
    )
    expect(
      next.find((r) => r.user_id === me && r.season_number === 1),
    ).toMatchObject({ episodes: [1, 2], last_watched_at: 'now' })
    expect(
      next.find((r) => r.user_id === me && r.season_number === 2)?.episodes,
    ).toEqual([1])
    expect(next.find((r) => r.user_id === partner)).toEqual(base[1])
  })

  it('drops a season once its last episode is unmarked', () => {
    const next = applyEpisodeChange(
      base,
      me,
      't',
      'shared',
      [{ id: 1, season: 1, episode: 1 }],
      false,
    )
    expect(next).toEqual([base[1]])
  })

  it('never touches the other list', () => {
    const next = applyEpisodeChange(
      base,
      me,
      't',
      'personal',
      [{ id: 1, season: 1, episode: 1 }],
      false,
    )
    expect(next).toEqual(base)
  })
})

describe('episodeLabel', () => {
  it('reads as season and episode', () => {
    expect(episodeLabel({ seasonNumber: 2, episodeNumber: 5 })).toBe('T2 · E5')
  })
})

describe('isEpisodeAired', () => {
  const last = { seasonNumber: 2, episodeNumber: 3, airDate: null }
  it('follows the last aired episode for regular seasons', () => {
    const ep = (s: number, e: number) => ({
      seasonNumber: s,
      episodeNumber: e,
      airDate: '2099-01-01',
    })
    expect(isEpisodeAired(ep(1, 10), last, '2026-01-01')).toBe(true)
    expect(isEpisodeAired(ep(2, 3), last, '2026-01-01')).toBe(true)
    expect(isEpisodeAired(ep(2, 4), last, '2026-01-01')).toBe(false)
  })

  it('uses the air date for specials and unknown pointers', () => {
    const special = { seasonNumber: 0, episodeNumber: 1, airDate: '2025-01-01' }
    expect(isEpisodeAired(special, last, '2026-01-01')).toBe(true)
    expect(
      isEpisodeAired({ ...special, airDate: null }, null, '2026-01-01'),
    ).toBe(false)
  })
})

describe('withEpisodes', () => {
  it('returns a changed copy and leaves the original alone', () => {
    const original = watched({ 1: [1] })
    const next = withEpisodes(
      original,
      [{ id: 2, season: 1, episode: 2 }],
      true,
    )
    expect([...(next.get(1) ?? [])]).toEqual([1, 2])
    expect([...(original.get(1) ?? [])]).toEqual([1])
  })
})

describe('progressText', () => {
  it('describes each state', () => {
    expect(progressText(seriesProgress(ended, watched({ 1: [1, 2, 3] })))).toBe(
      '3 de 5 · sigue T2 · E1',
    )
    expect(
      progressText(seriesProgress(ended, watched({ 1: [1, 2, 3], 2: [1, 2] }))),
    ).toBe('Completa · 5 episodios')
    expect(
      progressText(
        seriesProgress({ ...ended, seasons: [], lastAired: null }, null),
      ),
    ).toBe('Aún sin episodios emitidos')
  })
})
