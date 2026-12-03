import { describe, expect, it } from 'vitest'
import {
  addedLabel,
  daysAgo,
  groupRecent,
  indexByTmdb,
  isNewlyAdded,
  placementLabel,
  queueMemberships,
  recentBucket,
  sortByAddedAt,
} from '@/lib/recent'
import {
  makeItem,
  makePersonalPending,
  makeSharedPending,
  makeTitle,
} from '@/lib/testing'

// Local noon avoids any timezone edge when counting calendar days.
const now = new Date(2026, 11, 2, 12, 0, 0)
const at = (daysBack: number, hour = 10) =>
  new Date(2026, 11, 2 - daysBack, hour, 0, 0).toISOString()

describe('daysAgo', () => {
  it('counts calendar days, not 24-hour periods', () => {
    expect(daysAgo(at(0, 0), now)).toBe(0)
    expect(daysAgo(at(1, 23), now)).toBe(1)
    expect(daysAgo(at(10), now)).toBe(10)
  })

  it('treats invalid dates as infinitely old', () => {
    expect(daysAgo('nope', now)).toBe(Number.POSITIVE_INFINITY)
  })
})

describe('sortByAddedAt', () => {
  it('orders by the real incorporation date, newest first', () => {
    const old = makeItem({ ownAddedAt: at(5) })
    const fresh = makeItem({ ownAddedAt: at(0) })
    const mid = makeItem({ partnerAddedAt: at(2) })
    expect(sortByAddedAt([old, fresh, mid])).toEqual([fresh, mid, old])
  })

  it('ignores queue positions entirely', () => {
    // #1 in the queue but added long ago; #9 added today.
    const first = makeSharedPending({ sharedPosition: 1, ownAddedAt: at(20) })
    const last = makeSharedPending({ sharedPosition: 9, ownAddedAt: at(0) })
    expect(sortByAddedAt([first, last])).toEqual([last, first])
  })
})

describe('isNewlyAdded', () => {
  it('marks titles added in the last three days', () => {
    expect(isNewlyAdded(makeItem({ ownAddedAt: at(0) }), now)).toBe(true)
    expect(isNewlyAdded(makeItem({ ownAddedAt: at(2) }), now)).toBe(true)
    expect(isNewlyAdded(makeItem({ ownAddedAt: at(3) }), now)).toBe(false)
  })

  it('uses the earliest household row, not the latest', () => {
    const item = makeItem({ ownAddedAt: at(0), partnerAddedAt: at(10) })
    expect(isNewlyAdded(item, now)).toBe(false)
  })
})

describe('addedLabel', () => {
  it('speaks in days and weeks for recent dates', () => {
    expect(addedLabel(at(0), now)).toBe('Hoy')
    expect(addedLabel(at(1), now)).toBe('Ayer')
    expect(addedLabel(at(4), now)).toBe('Hace 4 días')
    expect(addedLabel(at(7), now)).toBe('Hace 1 semana')
    expect(addedLabel(at(20), now)).toBe('Hace 2 semanas')
  })

  it('falls back to a date for older titles', () => {
    expect(addedLabel(at(60), now)).toMatch(/oct/)
  })
})

describe('groupRecent', () => {
  it('groups by period, newest first, skipping empty groups', () => {
    const today = makeItem({ title: makeTitle({ id: 't' }), ownAddedAt: at(0) })
    const yesterday = makeItem({
      title: makeTitle({ id: 'y' }),
      ownAddedAt: at(1),
    })
    const older = makeItem({
      title: makeTitle({ id: 'o' }),
      ownAddedAt: at(90),
    })
    const groups = groupRecent([older, today, yesterday], now)
    expect(groups.map((g) => g.label)).toEqual(['Hoy', 'Ayer', 'Antes'])
    expect(groups.map((g) => g.items.map((i) => i.title.id))).toEqual([
      ['t'],
      ['y'],
      ['o'],
    ])
  })

  it('maps days to buckets', () => {
    expect(recentBucket(at(3), now)).toBe('week')
    expect(recentBucket(at(15), now)).toBe('month')
  })
})

describe('queueMemberships', () => {
  it('lists both queues for a title in both, once', () => {
    const both = makeItem({
      ownStatus: 'watchlist',
      ownScope: 'personal',
      partnerStatus: 'watchlist',
      partnerScope: 'shared',
      sharedPosition: 2,
      personalPosition: 1,
    })
    expect(queueMemberships(both)).toEqual([
      { scope: 'shared', position: 2 },
      { scope: 'personal', position: 1 },
    ])
  })

  it('lists one queue or none', () => {
    expect(
      queueMemberships(makePersonalPending({ personalPosition: 3 })),
    ).toEqual([{ scope: 'personal', position: 3 }])
    expect(queueMemberships(makeItem({ ownStatus: 'watched' }))).toEqual([])
  })
})

describe('indexByTmdb', () => {
  it('recognizes a TMDB result already in the catalog, per media type', () => {
    const movie = makeItem({
      title: makeTitle({ tmdb_id: 42, media_type: 'movie' }),
    })
    const index = indexByTmdb([movie])
    expect(index.get('42:movie')).toBe(movie)
    // Same TMDB id as a series is a different title.
    expect(index.get('42:tv')).toBeUndefined()
  })
})

describe('placementLabel', () => {
  it('lists queue memberships with positions', () => {
    expect(
      placementLabel(
        makeItem({
          ownStatus: 'watchlist',
          ownScope: 'personal',
          partnerStatus: 'watchlist',
          partnerScope: 'shared',
          sharedPosition: 2,
          personalPosition: 1,
        }),
      ),
    ).toBe('Para el hogar #2 · Solo para mí #1')
  })

  it('falls back to the state for titles in no queue', () => {
    expect(placementLabel(makeItem({ ownStatus: 'watched' }))).toBe('Visto')
    expect(placementLabel(makeItem({ ownStatus: 'watching' }))).toBe('Viendo')
    expect(placementLabel(makeItem())).toBe('En tu catálogo')
  })
})
