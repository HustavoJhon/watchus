import { describe, expect, it } from 'vitest'
import {
  allowedTypos,
  editDistance,
  matchesText,
  normalizeText,
  prepareQuery,
  scoreName,
  scoreNames,
} from '@/lib/search-text'

describe('normalizeText', () => {
  it('ignores case, accents and punctuation', () => {
    expect(normalizeText('  La Casa de Papél ')).toBe('la casa de papel')
    expect(normalizeText('ÉLITE')).toBe('elite')
    expect(normalizeText('Spider-Man: No Way Home')).toBe(
      'spider man no way home',
    )
    expect(normalizeText('Año')).toBe('ano')
  })

  it('keeps non-latin scripts searchable', () => {
    expect(normalizeText('千と千尋の神隠し')).toBe('千と千尋の神隠し')
  })

  it('handles empty values', () => {
    expect(normalizeText(null)).toBe('')
    expect(normalizeText('')).toBe('')
    expect(normalizeText(' -- ')).toBe('')
  })
})

describe('editDistance', () => {
  it('counts insertions, deletions, substitutions and transpositions', () => {
    expect(editDistance('interstelar', 'interstellar')).toBe(1)
    expect(editDistance('things', 'thigns')).toBe(1)
    expect(editDistance('dune', 'dune')).toBe(0)
    expect(editDistance('abc', 'xyz')).toBe(3)
  })

  it('stops early beyond the allowed maximum', () => {
    expect(editDistance('aaaaaaaa', 'bbbbbbbb', 1)).toBe(2)
  })
})

describe('allowedTypos', () => {
  it('gives short words no tolerance', () => {
    expect(allowedTypos(3)).toBe(0)
    expect(allowedTypos(4)).toBe(0)
    expect(allowedTypos(5)).toBe(1)
    expect(allowedTypos(9)).toBe(2)
  })
})

describe('scoreName', () => {
  const score = (query: string, name: string) =>
    scoreName(prepareQuery(query), name)

  it('matches regardless of case and accents', () => {
    expect(score('la casa de papel', 'La Casa de Papél')).toBe(100)
    expect(score('ELITE', 'Élite')).toBe(100)
    expect(score('pokemon', 'Pokémon')).toBe(100)
  })

  it('ranks exact > prefix > phrase > word matches', () => {
    const exact = score('dark', 'Dark')
    const prefix = score('dark', 'Dark Matter')
    const phrase = score('matter', 'Dark Matter')
    const words = score('matter dark', 'Dark Matter')
    expect(exact).toBeGreaterThan(prefix)
    expect(prefix).toBeGreaterThan(phrase)
    expect(phrase).toBeGreaterThan(words)
    expect(words).toBeGreaterThan(0)
  })

  it('ignores spaces and hyphens inside names', () => {
    expect(score('spiderman', 'Spider-Man: Homecoming')).toBeGreaterThan(0)
  })

  it('tolerates small typos on long words', () => {
    expect(score('interstelar', 'Interstellar')).toBeGreaterThan(0)
    expect(score('stranger thigs', 'Stranger Things')).toBeGreaterThan(0)
    expect(score('breakng bad', 'Breaking Bad')).toBeGreaterThan(0)
    // Typo while still typing the word.
    expect(score('oppenhe', 'Oppenheimer')).toBeGreaterThan(0)
    expect(score('openheimer', 'Oppenheimer')).toBeGreaterThan(0)
    expect(score('opemheim', 'Oppenheimer')).toBe(0)
  })

  it('does not return irrelevant titles', () => {
    // Short words need an exact or prefix match.
    expect(score('casa', 'Cast Away')).toBe(0)
    expect(score('dark', 'Dune')).toBe(0)
    // Every query word must match.
    expect(score('dark knight', 'Dark')).toBe(0)
    // Too many typos for the word length.
    expect(score('interxxxllar', 'Interstellar')).toBe(0)
  })

  it('prefers a clean match over a typo-tolerant one', () => {
    expect(score('things', 'Stranger Things')).toBeGreaterThan(
      score('thigns', 'Stranger Things'),
    )
  })
})

describe('scoreNames', () => {
  it('uses the best of the translated and original titles', () => {
    const prepared = prepareQuery('money heist')
    expect(scoreNames(prepared, ['La casa de papel', 'Money Heist'])).toBe(100)
    expect(scoreNames(prepared, ['La casa de papel', null])).toBe(0)
  })
})

describe('matchesText', () => {
  it('matches everything for an empty query', () => {
    expect(matchesText('   ', ['Dune'])).toBe(true)
  })

  it('finds a title by its original name', () => {
    expect(matchesText('chihiro', ['El viaje de Chihiro'])).toBe(true)
    expect(
      matchesText('千と千尋', ['El viaje de Chihiro', '千と千尋の神隠し']),
    ).toBe(true)
  })
})
