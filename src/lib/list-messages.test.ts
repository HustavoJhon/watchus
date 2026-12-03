import { describe, expect, it } from 'vitest'
import { describeListError, statusToastTitle } from '@/lib/list-messages'
import { makeItem, makeParticipation } from '@/lib/testing'

describe('describeListError', () => {
  it('explains why Hogar refused to drop a title the partner started', () => {
    expect(
      describeListError(
        { message: 'Your partner already started watching this title.' },
        'Dark',
      ),
    ).toMatch(/Tu pareja ya empezó «Dark»/)
  })

  it('handles stale lists, households, dates and sessions', () => {
    expect(
      describeListError(new Error('The title is not in this list.'), 'X'),
    ).toMatch(/ya no estaba en la lista/)
    expect(
      describeListError({ message: 'You do not belong to a household.' }, 'X'),
    ).toMatch(/hogar/)
    expect(
      describeListError(
        { message: 'The completion date is out of range.' },
        'X',
      ),
    ).toBe('Esa fecha no es válida.')
    expect(describeListError('Not authenticated', 'X')).toMatch(/sesión/)
  })

  it('falls back to the title name for anything unknown', () => {
    expect(describeListError(null, 'Dune')).toBe('Dune')
  })
})

describe('statusToastTitle', () => {
  it('says the title stays in Hogar while the partner has not finished', () => {
    const item = makeItem({ partnerShared: makeParticipation() })
    expect(statusToastTitle(item, 'shared', 'watched')).toMatch(
      /sigue en Hogar/,
    )
  })

  it('says it leaves the list otherwise', () => {
    const done = makeItem({
      partnerShared: makeParticipation({ status: 'watched' }),
    })
    expect(statusToastTitle(done, 'shared', 'watched')).toBe(
      'Visto · sale de Hogar',
    )
    // The partner's Hogar status never matters for Para mí.
    expect(
      statusToastTitle(
        makeItem({ partnerShared: makeParticipation() }),
        'personal',
        'watched',
      ),
    ).toBe('Visto · sale de Para mí')
  })

  it('names the other statuses', () => {
    expect(statusToastTitle(makeItem(), 'shared', 'watching')).toBe('Viendo')
    expect(statusToastTitle(makeItem(), 'personal', 'watchlist')).toBe(
      'Pendiente en Para mí',
    )
  })
})
