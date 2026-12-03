import { describe, expect, it } from 'vitest'
import { getWatchTonightCandidates, pickWatchTonight } from '@/lib/watch'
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
const onePending = ownWatched
const partnerPending = partnerWatched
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

describe('pickWatchTonight', () => {
  it('returns the single candidate for empty-ish catalogs (case D)', () => {
    expect(pickWatchTonight([bothPending])).toEqual(bothPending)
    expect(pickWatchTonight([bothPending, bothWatched])).toEqual(bothPending)
  })

  it('returns null when everything is already watched by both (case C)', () => {
    expect(pickWatchTonight([bothWatched, bothWatched])).toBeNull()
    expect(pickWatchTonight([])).toBeNull()
  })

  it('picks deterministically with an injected RNG (case E)', () => {
    const candidates = [onePending, partnerPending]
    expect(pickWatchTonight(candidates, () => 0)).toEqual(onePending)
    expect(pickWatchTonight(candidates, () => 0.99)).toEqual(partnerPending)
    expect(pickWatchTonight(candidates, () => 1)).toEqual(partnerPending)
  })

  it('allows a different pick on the next roll', () => {
    const candidates = [onePending, partnerPending]
    const first = pickWatchTonight(candidates, () => 0)
    const second = pickWatchTonight(candidates, () => 0.51)
    expect(first).not.toEqual(second)
  })

  it('is deterministic for the same catalog and RNG', () => {
    const candidates = [onePending, partnerPending]
    expect(pickWatchTonight(candidates, () => 0.4)).toEqual(
      pickWatchTonight(candidates, () => 0.4),
    )
  })
})
