import { describe, expect, it } from 'vitest'
import { continueWatching, uniqueTitles } from '@/lib/continue-watching'
import type { TitleProgress } from '@/lib/episode-progress'
import { makeItem, makeParticipation, makeTitle } from '@/lib/testing'

describe('continueWatching', () => {
  const older = makeItem({
    title: makeTitle({ id: 'older' }),
    ownPersonal: makeParticipation({
      status: 'watching',
      updatedAt: '2026-01-01T00:00:00Z',
    }),
  })
  const newer = makeItem({
    title: makeTitle({ id: 'newer' }),
    ownShared: makeParticipation({
      status: 'watching',
      updatedAt: '2026-03-01T00:00:00Z',
    }),
  })
  const pending = makeItem({
    title: makeTitle({ id: 'pending' }),
    ownShared: makeParticipation(),
  })
  const partnerWatching = makeItem({
    title: makeTitle({ id: 'partner' }),
    partnerShared: makeParticipation({ status: 'watching' }),
  })

  it('keeps only what the viewer is watching, most recent first', () => {
    const result = continueWatching(
      [older, pending, newer, partnerWatching],
      undefined,
    )
    expect(result.map((e) => `${e.item.title.id}:${e.scope}`)).toEqual([
      'newer:shared',
      'older:personal',
    ])
  })

  it('counts the last episode marked as activity', () => {
    const progress = new Map<string, TitleProgress>([
      [
        'older',
        {
          ownShared: null,
          ownPersonal: new Map([[1, new Set([1])]]),
          partnerShared: null,
          lastWatchedAt: '2026-06-01T00:00:00Z',
        },
      ],
    ])
    expect(
      continueWatching([older, newer], progress).map((e) => e.item.title.id),
    ).toEqual(['older', 'newer'])
  })

  it('lists a title watched in both lists once, as Hogar', () => {
    const both = makeItem({
      ownShared: makeParticipation({ status: 'watching' }),
      ownPersonal: makeParticipation({ status: 'watching' }),
    })
    expect(continueWatching([both], undefined)).toEqual([
      { item: both, scope: 'shared' },
    ])
  })
})

describe('uniqueTitles', () => {
  it('keeps the first appearance of each title', () => {
    const a = makeItem({ title: makeTitle({ id: 'a' }) })
    const b = makeItem({ title: makeTitle({ id: 'b' }) })
    expect(uniqueTitles([a, b, a])).toEqual([a, b])
  })
})
