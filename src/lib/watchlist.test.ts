import { describe, expect, it } from 'vitest'
import {
  isInPersonalWatchlist,
  isInSharedWatchlist,
  isPendingInScope,
  pendingInScope,
  queueSendOptions,
  watchlistCountLabel,
  watchlistScopeLabel,
  watchlistSections,
} from '@/lib/watchlist'
import { attachWatchlistOrder } from '@/lib/catalog-order'
import {
  makeItem,
  makePersonalPending,
  makeSharedPending,
  makeTitle,
} from '@/lib/testing'

describe('isInSharedWatchlist', () => {
  it('is true when either member has the title pending as shared', () => {
    expect(isInSharedWatchlist(makeSharedPending())).toBe(true)
    expect(
      isInSharedWatchlist(
        makeItem({
          ownStatus: null,
          partnerStatus: 'watchlist',
          partnerScope: 'shared',
        }),
      ),
    ).toBe(true)
  })

  it('is false when nothing is pending, or only as personal', () => {
    expect(isInSharedWatchlist(makeItem({ ownStatus: 'watched' }))).toBe(false)
    expect(isInSharedWatchlist(makeItem())).toBe(false)
    // A partner holding it personally must not publish it to the household.
    expect(
      isInSharedWatchlist(
        makeItem({
          ownStatus: null,
          partnerStatus: 'watchlist',
          partnerScope: 'personal',
        }),
      ),
    ).toBe(false)
    expect(isInSharedWatchlist(makePersonalPending())).toBe(false)
  })
})

describe('isInPersonalWatchlist', () => {
  it('depends only on the viewer own row', () => {
    expect(isInPersonalWatchlist(makePersonalPending())).toBe(true)
    expect(isInPersonalWatchlist(makeSharedPending())).toBe(false)
    // The partner's personal title is invisible here.
    expect(
      isInPersonalWatchlist(
        makeItem({
          ownStatus: 'watched',
          partnerStatus: 'watchlist',
          partnerScope: 'personal',
        }),
      ),
    ).toBe(false)
  })
})

describe('isPendingInScope', () => {
  it('routes to the right queue', () => {
    const shared = makeSharedPending()
    const personal = makePersonalPending()
    expect(isPendingInScope(shared, 'shared')).toBe(true)
    expect(isPendingInScope(shared, 'personal')).toBe(false)
    expect(isPendingInScope(personal, 'personal')).toBe(true)
    expect(isPendingInScope(personal, 'shared')).toBe(false)
  })
})

describe('pendingInScope', () => {
  it('filters a mixed catalog to one queue', () => {
    const shared = makeSharedPending()
    const personal = makePersonalPending()
    const watched = makeItem({ ownStatus: 'watched' })

    expect(pendingInScope([watched, shared, personal], 'shared')).toEqual([
      shared,
    ])
    expect(pendingInScope([watched, shared, personal], 'personal')).toEqual([
      personal,
    ])
  })
})

describe('watchlistSections', () => {
  it('splits the catalog into both queues and counts them', () => {
    const shared = makeSharedPending()
    const personal = makePersonalPending()
    const bothQueues = makeItem({
      ownStatus: 'watchlist',
      ownScope: 'personal',
      partnerStatus: 'watchlist',
      partnerScope: 'shared',
    })

    const sections = watchlistSections([shared, personal, bothQueues])

    expect(sections.shared).toEqual([shared, bothQueues])
    expect(sections.personal).toEqual([personal, bothQueues])
    // A title in both queues is pending twice, once per list.
    expect(sections.total).toBe(4)
  })
})

describe('watchlistCountLabel', () => {
  it('pluralizes the count', () => {
    expect(watchlistCountLabel(0)).toBe('0 títulos en la lista')
    expect(watchlistCountLabel(1)).toBe('1 título en la lista')
    expect(watchlistCountLabel(3)).toBe('3 títulos en la lista')
  })
})

describe('watchlistScopeLabel', () => {
  it('labels both queues', () => {
    expect(watchlistScopeLabel('shared')).toBe('Para el hogar')
    expect(watchlistScopeLabel('personal')).toBe('Solo para mí')
  })
})

describe('queue order after attaching both queues', () => {
  // Regression: the catalog is sorted by the queue attached last (personal),
  // which used to leak into the household section's order.
  it('keeps each section in its own position order', () => {
    const a = makeSharedPending({
      title: makeTitle({ id: 'a' }),
      ownAddedAt: '2026-01-03T00:00:00Z',
    })
    const b = makeSharedPending({
      title: makeTitle({ id: 'b' }),
      ownAddedAt: '2026-01-02T00:00:00Z',
    })
    const c = makeSharedPending({
      title: makeTitle({ id: 'c' }),
      ownAddedAt: '2026-01-01T00:00:00Z',
    })
    const p1 = makePersonalPending({ title: makeTitle({ id: 'p1' }) })
    const p2 = makePersonalPending({ title: makeTitle({ id: 'p2' }) })

    const withShared = attachWatchlistOrder(
      [a, b, c, p1, p2],
      [
        { title_id: 'b', position: 1 },
        { title_id: 'a', position: 2 },
        { title_id: 'c', position: 3 },
      ],
      'shared',
    )
    const both = attachWatchlistOrder(
      withShared,
      [
        { title_id: 'p2', position: 1 },
        { title_id: 'p1', position: 2 },
      ],
      'personal',
    )

    const sections = watchlistSections(both)
    expect(sections.shared.map((i) => i.title.id)).toEqual(['b', 'a', 'c'])
    expect(sections.shared.map((i) => i.sharedPosition)).toEqual([1, 2, 3])
    expect(sections.personal.map((i) => i.title.id)).toEqual(['p2', 'p1'])
    expect(sections.personal.map((i) => i.personalPosition)).toEqual([1, 2])
  })
})

describe('queueSendOptions', () => {
  it('offers both queues for a title not in the catalog', () => {
    expect(queueSendOptions(null)).toEqual([
      { scope: 'shared', label: 'Añadir a Para el hogar' },
      { scope: 'personal', label: 'Añadir a Solo para mí' },
    ])
  })

  it('offers only the queue a pending title is not in, as a move', () => {
    expect(queueSendOptions(makeSharedPending())).toEqual([
      { scope: 'personal', label: 'Mover a Solo para mí' },
    ])
    expect(queueSendOptions(makePersonalPending())).toEqual([
      { scope: 'shared', label: 'Mover a Para el hogar' },
    ])
  })

  it('offers nothing for a title already in both queues', () => {
    const both = makeItem({
      ownStatus: 'watchlist',
      ownScope: 'personal',
      partnerStatus: 'watchlist',
      partnerScope: 'shared',
    })
    expect(queueSendOptions(both)).toEqual([])
  })

  it('says explicitly when a watched or ongoing title changes state', () => {
    expect(
      queueSendOptions(makeItem({ ownStatus: 'watched' })).map((o) => o.label),
    ).toEqual(['Ver otra vez en Para el hogar', 'Ver otra vez en Solo para mí'])
    expect(
      queueSendOptions(makeItem({ ownStatus: 'watching' })).map((o) => o.label),
    ).toEqual(['Pasar a Para el hogar', 'Pasar a Solo para mí'])
  })

  it('treats a partner-only household title as already in that queue', () => {
    const partnerShared = makeItem({
      partnerStatus: 'watchlist',
      partnerScope: 'shared',
    })
    expect(queueSendOptions(partnerShared)).toEqual([
      { scope: 'personal', label: 'Añadir a Solo para mí' },
    ])
  })
})
