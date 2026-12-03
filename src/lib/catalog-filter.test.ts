import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FILTERS,
  catalogSearch,
  filterCatalog,
  matchesCatalogQuery,
  matchesCatalogFilters,
  parseCatalogSearch,
  rankByQuery,
} from '@/lib/catalog-filter'
import type { TitleRow } from '@/lib/catalog'
import { makeItem, makeTitle } from '@/lib/testing'

function item(overrides: Partial<TitleRow> = {}) {
  return makeItem({
    title: makeTitle({
      title: 'Interstellar',
      original_title: null,
      ...overrides,
    }),
  })
}

const fixture = [
  item({ id: 'm1', title: 'Interstellar', media_type: 'movie' }),
  item({ id: 'm2', title: 'Dune', media_type: 'movie' }),
  item({ id: 't1', title: 'Dark', media_type: 'tv' }),
  item({ id: 't2', title: 'Stranger Things', media_type: 'tv' }),
]

const ids = (items: typeof fixture) => items.map((entry) => entry.title.id)

describe('matchesCatalogFilters', () => {
  it('keeps everything with no filters', () => {
    expect(
      fixture.filter((entry) => matchesCatalogFilters(entry, DEFAULT_FILTERS)),
    ).toHaveLength(4)
  })

  it('filters by type', () => {
    expect(
      ids(filterCatalog(fixture, catalogSearch({ type: 'movie' }))),
    ).toEqual(['m1', 'm2'])
    expect(ids(filterCatalog(fixture, catalogSearch({ type: 'tv' })))).toEqual([
      't1',
      't2',
    ])
  })

  it('combines the text with the type', () => {
    expect(
      ids(filterCatalog(fixture, catalogSearch({ type: 'tv', query: 'dark' }))),
    ).toEqual(['t1'])
  })

  it('never reorders: filtering keeps the incoming order', () => {
    const reversed = [...fixture].reverse()
    expect(ids(filterCatalog(reversed, DEFAULT_FILTERS))).toEqual(ids(reversed))
  })
})

describe('matchesCatalogQuery', () => {
  it('is case-insensitive and trims whitespace', () => {
    expect(matchesCatalogQuery(fixture[0], '  intersTellar ')).toBe(true)
    expect(matchesCatalogQuery(fixture[0], 'dune')).toBe(false)
  })

  it('matches partial titles', () => {
    expect(matchesCatalogQuery(fixture[3], 'things')).toBe(true)
  })

  it('empty query matches everything', () => {
    expect(matchesCatalogQuery(fixture[0], '   ')).toBe(true)
  })

  it('ignores accents in either direction', () => {
    expect(matchesCatalogQuery(item({ title: 'Élite' }), 'elite')).toBe(true)
    expect(matchesCatalogQuery(fixture[0], 'Interstéllar')).toBe(true)
  })

  it('tolerates a small typo without matching unrelated titles', () => {
    expect(matchesCatalogQuery(fixture[0], 'interstelar')).toBe(true)
    expect(matchesCatalogQuery(fixture[3], 'stranger thigs')).toBe(true)
    expect(matchesCatalogQuery(fixture[1], 'interstelar')).toBe(false)
  })

  it('finds a title by its original name', () => {
    const chihiro = item({
      title: 'El viaje de Chihiro',
      original_title: '千と千尋の神隠し',
    })
    expect(matchesCatalogQuery(chihiro, '千と千尋')).toBe(true)
  })

  it('still works when the row has no original_title column', () => {
    const legacy = item()
    delete (legacy.title as Partial<TitleRow>).original_title
    expect(matchesCatalogQuery(legacy, 'interstellar')).toBe(true)
  })
})

describe('rankByQuery', () => {
  it('puts the most relevant titles first and keeps ties stable', () => {
    const dark = item({ id: 'dark', title: 'Dark' })
    const darkMatter = item({ id: 'matter', title: 'Dark Matter' })
    const knight = item({ id: 'knight', title: 'The Dark Knight' })
    expect(ids(rankByQuery([knight, darkMatter, dark], 'dark'))).toEqual([
      'dark',
      'matter',
      'knight',
    ])
  })

  it('returns the input untouched for an empty query', () => {
    const items = [fixture[1], fixture[0]]
    expect(rankByQuery(items, ' ')).toBe(items)
  })
})

describe('parseCatalogSearch (old /app/catalog links)', () => {
  it('falls back to defaults for unknown values', () => {
    expect(parseCatalogSearch({ scope: 'x', type: 'book', query: 3 })).toEqual({
      scope: 'all',
      type: 'all',
      query: '',
    })
  })

  it('keeps the queue, type and text a link asked for', () => {
    expect(
      parseCatalogSearch({
        view: 'queue',
        scope: 'personal',
        type: 'tv',
        query: 'dark',
        status: 'watchlist',
      }),
    ).toEqual({ scope: 'personal', type: 'tv', query: 'dark' })
  })
})
