import { describe, expect, it } from 'vitest'
import {
  addedAtOf,
  attachParticipations,
  buildCatalog,
  ownParticipation,
  watchedByBoth,
} from '@/lib/catalog'
import { makeItem, makeTitle } from '@/lib/testing'
import type { CatalogItem } from '@/lib/catalog'
import type { TitleRow } from '@/lib/catalog'

function title(overrides: Partial<TitleRow> = {}): TitleRow {
  return {
    id: 'title-1',
    tmdb_id: 157336,
    media_type: 'movie',
    title: 'Interstellar',
    year: 2014,
    overview: '',
    poster_path: null,
    backdrop_path: null,
    genres: [],
    original_title: null,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function stateRow(
  userId: string,
  t: TitleRow,
  overrides: Partial<{
    watch_status: 'watchlist' | 'watching' | 'watched' | null
    watch_scope: 'shared' | 'personal'
    watched_at: string | null
    rating: number | null
    is_favorite: boolean
    updated_at: string | null
    created_at: string | null
  }> = {},
) {
  return {
    user_id: userId,
    watch_status: overrides.watch_status ?? null,
    watch_scope: overrides.watch_scope ?? 'shared',
    watched_at: overrides.watched_at ?? null,
    rating: overrides.rating ?? null,
    is_favorite: overrides.is_favorite ?? false,
    updated_at: overrides.updated_at ?? null,
    created_at: overrides.created_at ?? null,
    title: t,
  }
}

describe('buildCatalog', () => {
  it('groups own and partner rows per title', () => {
    const t = title()
    const rows = [
      stateRow('me', t, { watch_status: 'watching' }),
      stateRow('partner', t, { watch_status: 'watched', rating: 4.5 }),
    ]

    const [item] = buildCatalog(rows, 'me')

    expect(item.title.title).toBe('Interstellar')
    expect(item.ownStatus).toBe('watching')
    expect(item.partnerStatus).toBe('watched')
    expect(item.ownRating).toBeNull()
    expect(item.partnerWatchedAt).toBeNull()
  })

  it('returns one item per title even with multiple state rows', () => {
    const t = title()
    const rows = [
      stateRow('me', t, { watch_status: 'watched' }),
      stateRow('partner', t, { watch_status: 'watched' }),
      stateRow('me', title({ id: 'title-2', title: 'Dune', tmdb_id: 399055 })),
    ]

    const items = buildCatalog(rows, 'me')
    expect(items).toHaveLength(2)
  })

  it('keeps own favorite and rating when partner lacks state', () => {
    const t = title()
    const rows = [
      stateRow('me', t, { is_favorite: true, rating: 3.5 }),
      stateRow('partner', t),
    ]
    const [item] = buildCatalog(rows, 'me')
    expect(item.ownFavorite).toBe(true)
    expect(item.ownRating).toBe(3.5)
  })

  it('carries each row own watch scope', () => {
    const t = title()
    const rows = [
      stateRow('me', t, { watch_status: 'watchlist', watch_scope: 'personal' }),
      stateRow('partner', t, {
        watch_status: 'watchlist',
        watch_scope: 'shared',
      }),
    ]
    const [item] = buildCatalog(rows, 'me')
    expect(item.ownScope).toBe('personal')
    expect(item.partnerScope).toBe('shared')
  })

  it('defaults a missing scope to shared', () => {
    const [item] = buildCatalog(
      [stateRow('me', title(), { watch_status: 'watchlist' })],
      'me',
    )
    expect(item.ownScope).toBe('shared')
  })

  it('does not merge a movie and a series that share a TMDB id', () => {
    const movie = title()
    // Same tmdb_id, different local id and media_type: these are two entries.
    const series = title({ id: 'title-2', media_type: 'tv', title: 'Dune' })
    const rows = [
      stateRow('me', movie, { watch_status: 'watched' }),
      stateRow('partner', movie, { watch_status: 'watchlist' }),
      stateRow('me', series, {
        watch_status: 'watchlist',
        watch_scope: 'personal',
      }),
    ]

    const items = buildCatalog(rows, 'me')

    expect(items).toHaveLength(2)
    expect(items.map((i) => i.title.id)).toEqual([movie.id, series.id])
    expect(items[0].partnerStatus).toBe('watchlist')
    expect(items[1].partnerStatus).toBeNull()
    expect(items[1].ownScope).toBe('personal')
  })

  it('reports a default shared scope when the member has no row', () => {
    const items = buildCatalog(
      [stateRow('partner', title(), { watch_status: 'watchlist' })],
      'me',
    )
    expect(items[0].ownStatus).toBeNull()
    expect(items[0].ownScope).toBeNull()
    expect(items[0].partnerScope).toBe('shared')
  })
})

describe('watchedByBoth', () => {
  it('is true only when both members watched the title', () => {
    const base: CatalogItem = {
      title: title(),
      ownStatus: 'watched',
      ownWatchedAt: '2026-01-01',
      ownRating: null,
      ownFavorite: false,
      partnerStatus: 'watched',
      partnerWatchedAt: '2026-01-02',
      partnerRating: null,
      ownUpdatedAt: null,
      partnerUpdatedAt: null,
      ownScope: 'shared',
      partnerScope: 'shared',
      ownAddedAt: null,
      partnerAddedAt: null,
      sharedPosition: null,
      personalPosition: null,
      ownShared: null,
      ownPersonal: null,
      partnerShared: null,
    }
    expect(watchedByBoth(base)).toBe(true)
    expect(watchedByBoth({ ...base, partnerStatus: 'watchlist' })).toBe(false)
    expect(watchedByBoth({ ...base, ownStatus: 'watching' })).toBe(false)
  })
})

describe('addedAtOf', () => {
  it('uses the household row date, not the global title creation', () => {
    // The title row was created long ago by another household.
    const t = title({ created_at: '2020-01-01T00:00:00Z' })
    const [item] = buildCatalog(
      [
        stateRow('me', t, { created_at: '2026-12-01T10:00:00Z' }),
        stateRow('partner', t, { created_at: '2026-11-30T09:00:00Z' }),
      ],
      'me',
    )
    expect(item.ownAddedAt).toBe('2026-12-01T10:00:00Z')
    expect(item.partnerAddedAt).toBe('2026-11-30T09:00:00Z')
    expect(addedAtOf(item)).toBe('2026-11-30T09:00:00Z')
  })

  it('falls back to the title date when no row carries one', () => {
    const [item] = buildCatalog(
      [stateRow('me', title({ created_at: '2026-05-05T00:00:00Z' }))],
      'me',
    )
    expect(addedAtOf(item)).toBe('2026-05-05T00:00:00Z')
  })
})

describe('attachParticipations', () => {
  const me = 'me'
  const partner = 'partner'
  const row = (
    user_id: string,
    title_id: string,
    scope: 'shared' | 'personal',
    status: 'watchlist' | 'watching' | 'watched',
  ) => ({
    user_id,
    title_id,
    scope,
    status,
    started_at: null,
    completed_at: status === 'watched' ? '2026-02-01T00:00:00Z' : null,
    updated_at: '2026-02-01T00:00:00Z',
  })

  it('places each participation by person and list', () => {
    const [item] = attachParticipations(
      [makeItem({ title: makeTitle({ id: 't' }) })],
      [
        row(me, 't', 'shared', 'watched'),
        row(me, 't', 'personal', 'watching'),
        row(partner, 't', 'shared', 'watchlist'),
      ],
      me,
    )
    expect(item.ownShared?.status).toBe('watched')
    expect(item.ownShared?.completedAt).toBe('2026-02-01T00:00:00Z')
    expect(item.ownPersonal?.status).toBe('watching')
    expect(item.partnerShared?.status).toBe('watchlist')
    expect(ownParticipation(item, 'personal')).toBe(item.ownPersonal)
  })

  it('never attaches a partner Para mí row, even if one arrived', () => {
    const [item] = attachParticipations(
      [makeItem({ title: makeTitle({ id: 't' }) })],
      [row(partner, 't', 'personal', 'watching')],
      me,
    )
    expect(item.ownPersonal).toBeNull()
    expect(item.partnerShared).toBeNull()
  })

  it('leaves titles without participations untouched', () => {
    const items = [makeItem({ title: makeTitle({ id: 'other' }) })]
    expect(attachParticipations(items, [], me)).toEqual(items)
  })
})
