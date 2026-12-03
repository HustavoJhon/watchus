import { describe, expect, it } from 'vitest'
import {
  applyOptimisticPositions,
  applyPendingOrder,
  attachWatchlistOrder,
  availableQueueMoves,
  compareWatchlistPosition,
  moveItem,
  planQueueMove,
  positionForScope,
  reorderWithSubset,
  sortByWatchlistPosition,
} from '@/lib/catalog-order'
import { makeItem } from '@/lib/testing'

describe('compareWatchlistPosition', () => {
  it('sorts pending titles by position, non-pending after them', () => {
    const pending1 = makeItem({ sharedPosition: 1 })
    const pending2 = makeItem({ sharedPosition: 2 })
    const none = makeItem({ sharedPosition: null })

    const sorted = [none, pending2, pending1].sort((a, b) =>
      compareWatchlistPosition(a, b, 'shared'),
    )
    expect(sorted.map((i) => i.sharedPosition)).toEqual([1, 2, null])
  })

  it('reads the position of the requested queue only', () => {
    const item = makeItem({ sharedPosition: 1, personalPosition: 7 })
    expect(positionForScope(item, 'shared')).toBe(1)
    expect(positionForScope(item, 'personal')).toBe(7)
  })

  it('puts unpositioned titles last, oldest incorporation first', () => {
    const newer = makeItem({
      sharedPosition: null,
      ownAddedAt: '2026-12-02T00:00:00Z',
    })
    const older = makeItem({
      sharedPosition: null,
      ownAddedAt: '2026-11-01T00:00:00Z',
    })
    const first = makeItem({ sharedPosition: 1 })
    const sorted = [newer, first, older].sort((x, y) =>
      compareWatchlistPosition(x, y, 'shared'),
    )
    expect(sorted.map((i) => i.title.id)).toEqual([
      first.title.id,
      older.title.id,
      newer.title.id,
    ])
  })
})

describe('sortByWatchlistPosition', () => {
  it('does not mutate the input array', () => {
    const items = [
      makeItem({ sharedPosition: 2 }),
      makeItem({ sharedPosition: 1 }),
    ]
    const original = [...items]
    sortByWatchlistPosition(items, 'shared')
    expect(items).toEqual(original)
  })
})

describe('attachWatchlistOrder', () => {
  it('maps shared order rows onto items and sorts by position', () => {
    const a = makeItem({ sharedPosition: null })
    const b = makeItem({ sharedPosition: null })
    const result = attachWatchlistOrder(
      [a, b],
      [
        { title_id: b.title.id, position: 1 },
        { title_id: a.title.id, position: 2 },
      ],
      'shared',
    )
    expect(result.map((i) => i.title.id)).toEqual([b.title.id, a.title.id])
    expect(result[0].sharedPosition).toBe(1)
    expect(result[1].sharedPosition).toBe(2)
  })

  it('writes personal rows without disturbing the shared positions', () => {
    const a = makeItem({ sharedPosition: 1 })
    const b = makeItem({ sharedPosition: 2 })
    const result = attachWatchlistOrder(
      [a, b],
      [
        { title_id: b.title.id, position: 1 },
        { title_id: a.title.id, position: 2 },
      ],
      'personal',
    )
    // Sorted by the personal queue (b first), shared positions left intact.
    expect(result.map((i) => i.title.id)).toEqual([b.title.id, a.title.id])
    expect(result.map((i) => i.personalPosition)).toEqual([1, 2])
    expect(result.map((i) => i.sharedPosition)).toEqual([2, 1])
  })
})

describe('applyOptimisticPositions', () => {
  it('writes 1..N onto the submitted queue only', () => {
    const a = makeItem({ sharedPosition: 1, personalPosition: 5 })
    const b = makeItem({ sharedPosition: 2, personalPosition: 6 })

    const result = applyOptimisticPositions(
      [a, b],
      [b.title.id, a.title.id],
      'shared',
    )

    const byId = new Map(result.map((i) => [i.title.id, i]))
    expect(byId.get(b.title.id)?.sharedPosition).toBe(1)
    expect(byId.get(a.title.id)?.sharedPosition).toBe(2)
    // The personal queue is a separate list and must not move.
    expect(byId.get(a.title.id)?.personalPosition).toBe(5)
    expect(byId.get(b.title.id)?.personalPosition).toBe(6)
  })

  it('nulls the position of titles left out of the order', () => {
    const a = makeItem({ sharedPosition: 1 })
    const b = makeItem({ sharedPosition: 2 })
    const result = applyOptimisticPositions([a, b], [a.title.id], 'shared')
    const byId = new Map(result.map((i) => [i.title.id, i.sharedPosition]))
    expect(byId.get(a.title.id)).toBe(1)
    expect(byId.get(b.title.id)).toBeNull()
  })
})

describe('moveItem', () => {
  it('moves an item to the target index', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
  })

  it('is a no-op for invalid indices', () => {
    expect(moveItem(['a', 'b'], -1, 1)).toEqual(['a', 'b'])
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b'])
  })
})

describe('applyPendingOrder', () => {
  it('moves the pending titles to the given order, others after', () => {
    const pendingFirst = makeItem({ sharedPosition: 1 })
    const pendingSecond = makeItem({ sharedPosition: 2 })
    const other = makeItem({ sharedPosition: null })

    const result = applyPendingOrder(
      [pendingFirst, pendingSecond, other],
      [pendingSecond.title.id, pendingFirst.title.id],
    )
    expect(result.map((i) => i.title.id)).toEqual([
      pendingSecond.title.id,
      pendingFirst.title.id,
      other.title.id,
    ])
  })

  it('drops ids not present in the items', () => {
    const a = makeItem()
    const result = applyPendingOrder([a], ['missing-id', a.title.id])
    expect(result.map((i) => i.title.id)).toEqual([a.title.id])
  })
})

describe('reorderWithSubset', () => {
  const full = ['a', 'b', 'c', 'd']

  it('reorders within the visible subset and keeps hidden items in place', () => {
    // Displayed: ['a', 'c']. Move a after c: it lands right after c.
    expect(reorderWithSubset(full, ['a', 'c'], 0, 1)).toEqual([
      'b',
      'c',
      'a',
      'd',
    ])
  })

  it('moves an item to the first visible slot without jumping hidden ones', () => {
    // Displayed: ['b', 'c', 'd']; 'a' is hidden at #1 and stays there.
    expect(reorderWithSubset(full, ['b', 'c', 'd'], 2, 0)).toEqual([
      'a',
      'd',
      'b',
      'c',
    ])
  })

  it('matches a plain move when nothing is hidden (drag & drop)', () => {
    for (let from = 0; from < full.length; from++) {
      for (let to = 0; to < full.length; to++) {
        expect(reorderWithSubset(full, full, from, to)).toEqual(
          moveItem(full, from, to),
        )
      }
    }
  })

  it('is a no-op when nothing changes', () => {
    expect(reorderWithSubset(full, ['a', 'c'], 0, 0)).toEqual(full)
  })
})

describe('planQueueMove', () => {
  const full = ['a', 'b', 'c', 'd']

  it('moves a title to #1 without touching the relative order of the rest', () => {
    expect(planQueueMove(full, full, 'c', 'top')).toEqual(['c', 'a', 'b', 'd'])
  })

  it('moves a title to the real end of the queue', () => {
    expect(planQueueMove(full, full, 'b', 'bottom')).toEqual([
      'a',
      'c',
      'd',
      'b',
    ])
  })

  it('moves one position up and down', () => {
    expect(planQueueMove(full, full, 'c', 'up')).toEqual(['a', 'c', 'b', 'd'])
    expect(planQueueMove(full, full, 'b', 'down')).toEqual(['a', 'c', 'b', 'd'])
  })

  it('returns null for moves that change nothing', () => {
    expect(planQueueMove(full, full, 'a', 'top')).toBeNull()
    expect(planQueueMove(full, full, 'a', 'up')).toBeNull()
    expect(planQueueMove(full, full, 'd', 'bottom')).toBeNull()
    expect(planQueueMove(full, full, 'd', 'down')).toBeNull()
    expect(planQueueMove(full, full, 'missing', 'top')).toBeNull()
  })

  it('uses the real edges for top/bottom while a filter hides titles', () => {
    // Only b and d are visible (e.g. «Películas»).
    const visible = ['b', 'd']
    expect(planQueueMove(full, visible, 'd', 'top')).toEqual([
      'd',
      'a',
      'b',
      'c',
    ])
    expect(planQueueMove(full, visible, 'b', 'bottom')).toEqual([
      'a',
      'c',
      'd',
      'b',
    ])
    // b is the first *visible* title but not #1: «Mover al principio» works.
    expect(planQueueMove(full, visible, 'b', 'top')).toEqual([
      'b',
      'a',
      'c',
      'd',
    ])
  })

  it('swaps with the visible neighbour for up/down under a filter', () => {
    const visible = ['b', 'd']
    expect(planQueueMove(full, visible, 'd', 'up')).toEqual([
      'a',
      'd',
      'b',
      'c',
    ])
    expect(planQueueMove(full, visible, 'b', 'up')).toBeNull()
  })

  it('always returns a permutation of the full queue', () => {
    for (const id of full) {
      for (const move of ['top', 'up', 'down', 'bottom'] as const) {
        const next = planQueueMove(full, full, id, move)
        if (next) expect([...next].sort()).toEqual([...full].sort())
      }
    }
  })
})

describe('availableQueueMoves', () => {
  it('disables the moves that would be no-ops', () => {
    expect(availableQueueMoves(['a', 'b'], ['a', 'b'], 'a')).toEqual({
      top: false,
      up: false,
      down: true,
      bottom: true,
    })
    expect(availableQueueMoves(['a'], ['a'], 'a')).toEqual({
      top: false,
      up: false,
      down: false,
      bottom: false,
    })
  })
})
