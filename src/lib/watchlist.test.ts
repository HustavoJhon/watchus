import { describe, expect, it } from 'vitest'
import {
  applyStatusChange,
  finishedInScope,
  isInPersonalWatchlist,
  isInSharedWatchlist,
  isPendingInScope,
  listCardStatus,
  listStatusOf,
  pendingInScope,
  queueSendOptions,
  watchlistCountLabel,
  watchlistScopeLabel,
  watchlistSections,
} from '@/lib/watchlist'
import { attachWatchlistOrder } from '@/lib/catalog-order'
import {
  makeItem,
  makeParticipation,
  makePersonalPending,
  makeSharedPending,
  makeTitle,
} from '@/lib/testing'

describe('isInSharedWatchlist', () => {
  it('follows the Hogar position, whoever added the title', () => {
    expect(isInSharedWatchlist(makeSharedPending())).toBe(true)
    // Added by the partner: the viewer is in it too, through the position.
    expect(
      isInSharedWatchlist(
        makeItem({
          sharedPosition: 3,
          partnerShared: makeParticipation(),
        }),
      ),
    ).toBe(true)
  })

  it('is false once the title left Hogar or was never in it', () => {
    expect(
      isInSharedWatchlist(
        makeItem({
          ownShared: makeParticipation({ status: 'watched' }),
          partnerShared: makeParticipation({ status: 'watched' }),
        }),
      ),
    ).toBe(false)
    expect(isInSharedWatchlist(makeItem())).toBe(false)
    expect(isInSharedWatchlist(makePersonalPending())).toBe(false)
  })
})

describe('isInPersonalWatchlist', () => {
  it('follows only the viewer own Para mí position', () => {
    expect(isInPersonalWatchlist(makePersonalPending())).toBe(true)
    expect(isInPersonalWatchlist(makeSharedPending())).toBe(false)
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
  it('splits the catalog into both lists and counts them', () => {
    const shared = makeSharedPending()
    const personal = makePersonalPending()
    const bothLists = makeItem({
      sharedPosition: 10,
      personalPosition: 10,
      ownShared: makeParticipation(),
      ownPersonal: makeParticipation({ status: 'watching' }),
    })

    const sections = watchlistSections([shared, personal, bothLists])

    expect(sections.shared).toEqual([shared, bothLists])
    expect(sections.personal).toEqual([personal, bothLists])
    // A title in both lists counts once per list.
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
    expect(watchlistScopeLabel('shared')).toBe('Hogar')
    expect(watchlistScopeLabel('personal')).toBe('Para mí')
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
  it('offers both lists for a title not in the catalog', () => {
    expect(queueSendOptions(null)).toEqual([
      { scope: 'shared', label: 'Añadir a Hogar' },
      { scope: 'personal', label: 'Añadir a Para mí' },
    ])
  })

  it('offers only the list a title is not in yet', () => {
    expect(queueSendOptions(makeSharedPending())).toEqual([
      { scope: 'personal', label: 'Añadir a Para mí' },
    ])
    expect(queueSendOptions(makePersonalPending())).toEqual([
      { scope: 'shared', label: 'Añadir a Hogar' },
    ])
  })

  it('offers nothing for a title already in both lists', () => {
    const both = makeItem({ sharedPosition: 1, personalPosition: 1 })
    expect(queueSendOptions(both)).toEqual([])
  })

  it('says «Ver otra vez» where the viewer already finished it', () => {
    const finishedInParaMi = makeItem({
      ownPersonal: makeParticipation({
        status: 'watched',
        completedAt: '2026-01-01T00:00:00Z',
      }),
    })
    expect(queueSendOptions(finishedInParaMi).map((o) => o.label)).toEqual([
      'Añadir a Hogar',
      'Ver otra vez en Para mí',
    ])
  })

  it('treats a partner-added Hogar title as already in Hogar', () => {
    const partnerAdded = makeItem({
      sharedPosition: 2,
      partnerShared: makeParticipation(),
    })
    expect(queueSendOptions(partnerAdded)).toEqual([
      { scope: 'personal', label: 'Añadir a Para mí' },
    ])
  })
})

describe('listStatusOf', () => {
  it('reads the viewer status in each list independently', () => {
    const entry = makeItem({
      sharedPosition: 1,
      personalPosition: null,
      ownShared: makeParticipation({ status: 'watching' }),
      ownPersonal: makeParticipation({ status: 'watched' }),
    })
    expect(listStatusOf(entry, 'shared')).toBe('watching')
    expect(listStatusOf(entry, 'personal')).toBe('watched')
  })

  it('treats a Hogar title without a participation yet as pending', () => {
    expect(listStatusOf(makeItem({ sharedPosition: 4 }), 'shared')).toBe(
      'watchlist',
    )
    expect(listStatusOf(makeItem(), 'shared')).toBeNull()
  })
})

describe('applyStatusChange (optimistic)', () => {
  const now = '2026-12-03T10:00:00.000Z'

  function hogar() {
    return [
      makeItem({ title: makeTitle({ id: 'a' }), sharedPosition: 1 }),
      makeItem({
        title: makeTitle({ id: 'b' }),
        sharedPosition: 2,
        ownShared: makeParticipation(),
        partnerShared: makeParticipation(),
      }),
      makeItem({ title: makeTitle({ id: 'c' }), sharedPosition: 3 }),
    ]
  }

  const positions = (items: ReturnType<typeof hogar>) =>
    items.map((i) => `${i.title.id}:${i.sharedPosition}`).join(',')

  it('keeps «Viendo» in place', () => {
    const next = applyStatusChange(hogar(), 'b', 'shared', 'watching', now)
    expect(positions(next)).toBe('a:1,b:2,c:3')
    expect(next[1].ownShared).toMatchObject({
      status: 'watching',
      startedAt: now,
    })
  })

  it('keeps a Hogar title the partner has not finished', () => {
    const next = applyStatusChange(hogar(), 'b', 'shared', 'watched', now)
    expect(positions(next)).toBe('a:1,b:2,c:3')
    expect(next[1].ownShared?.completedAt).toBe(now)
  })

  it('takes it out and closes the gap once both finished', () => {
    const items = hogar()
    items[1] = {
      ...items[1],
      partnerShared: makeParticipation({ status: 'watched' }),
    }
    const next = applyStatusChange(items, 'b', 'shared', 'watched', now)
    expect(positions(next)).toBe('a:1,b:null,c:2')
  })

  it('takes a finished Para mí title out without touching Hogar', () => {
    const items = [
      makeItem({
        title: makeTitle({ id: 'x' }),
        personalPosition: 1,
        sharedPosition: 1,
        ownPersonal: makeParticipation(),
        ownShared: makeParticipation(),
      }),
      makeItem({ title: makeTitle({ id: 'y' }), personalPosition: 2 }),
    ]
    const next = applyStatusChange(items, 'x', 'personal', 'watched', now)
    expect(next.map((i) => i.personalPosition)).toEqual([null, 1])
    expect(next[0].sharedPosition).toBe(1)
    expect(next[0].ownShared?.status).toBe('watchlist')
  })

  it('puts an undone title back at the end', () => {
    const items = [
      makeItem({ title: makeTitle({ id: 'x' }), personalPosition: 1 }),
      makeItem({
        title: makeTitle({ id: 'y' }),
        ownPersonal: makeParticipation({ status: 'watched', completedAt: now }),
      }),
    ]
    const next = applyStatusChange(items, 'y', 'personal', 'watching', now)
    expect(next.map((i) => i.personalPosition)).toEqual([1, 2])
  })

  it('leaves the list untouched for an unknown title', () => {
    const items = hogar()
    expect(applyStatusChange(items, 'zzz', 'shared', 'watched', now)).toBe(
      items,
    )
  })
})

describe('listCardStatus', () => {
  it('shows only the viewer status in Para mí', () => {
    const item = makeItem({
      personalPosition: 1,
      ownPersonal: makeParticipation({ status: 'watching' }),
      partnerShared: makeParticipation({ status: 'watched' }),
    })
    expect(listCardStatus(item, 'personal')).toEqual({
      status: 'watching',
      text: 'Viendo',
    })
  })

  it('says who is missing in Hogar', () => {
    const mineDone = makeItem({
      sharedPosition: 1,
      ownShared: makeParticipation({ status: 'watched' }),
      partnerShared: makeParticipation(),
    })
    expect(listCardStatus(mineDone, 'shared').text).toBe(
      'Visto · falta tu pareja',
    )
    const theirsDone = makeItem({
      sharedPosition: 1,
      ownShared: makeParticipation(),
      partnerShared: makeParticipation({ status: 'watched' }),
    })
    expect(listCardStatus(theirsDone, 'shared').text).toBe(
      'Pendiente · tu pareja ya lo vio',
    )
    const together = makeItem({
      sharedPosition: 1,
      ownShared: makeParticipation({ status: 'watching' }),
      partnerShared: makeParticipation({ status: 'watching' }),
    })
    expect(listCardStatus(together, 'shared').text).toBe('Viendo')
  })

  it('is empty for a title outside the list', () => {
    expect(listCardStatus(makeItem(), 'shared')).toEqual({
      status: null,
      text: '',
    })
  })
})

describe('finishedInScope', () => {
  it('lists what left the list, most recently finished first', () => {
    const early = makeItem({
      title: makeTitle({ id: 'early' }),
      ownPersonal: makeParticipation({
        status: 'watched',
        completedAt: '2026-01-01T00:00:00Z',
      }),
    })
    const late = makeItem({
      title: makeTitle({ id: 'late' }),
      ownPersonal: makeParticipation({
        status: 'watched',
        completedAt: '2026-05-01T00:00:00Z',
      }),
    })
    const pending = makePersonalPending()
    expect(
      finishedInScope([early, pending, late], 'personal').map(
        (i) => i.title.id,
      ),
    ).toEqual(['late', 'early'])
  })

  it('keeps a Hogar title out while the partner has it pending', () => {
    const waiting = makeItem({
      sharedPosition: 1,
      ownShared: makeParticipation({ status: 'watched' }),
      partnerShared: makeParticipation(),
    })
    expect(finishedInScope([waiting], 'shared')).toEqual([])
  })
})
