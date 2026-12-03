import { describe, expect, it } from 'vitest'
import {
  mapMovieToCandidate,
  mapMultiToCandidate,
  mapTvToCandidate,
  parseYear,
  resolveGenres,
} from '@/lib/tmdb/mapper'
import { posterUrl, backdropUrl } from '@/lib/tmdb/config'

describe('parseYear', () => {
  it('extracts the year from a release date', () => {
    expect(parseYear('2014-11-05')).toBe(2014)
  })

  it('handles first_air_date values', () => {
    expect(parseYear('2022-03-04')).toBe(2022)
  })

  it('returns null for empty, garbage or out-of-range values', () => {
    expect(parseYear(undefined)).toBeNull()
    expect(parseYear('')).toBeNull()
    expect(parseYear('nope')).toBeNull()
    expect(parseYear('1700')).toBeNull()
    expect(parseYear('2101-01-01')).toBeNull()
  })
})

describe('resolveGenres', () => {
  const genres = new Map([
    [28, 'Acción'],
    [18, 'Drama'],
    [10765, 'Ciencia ficción'],
  ])

  it('maps numeric ids to names', () => {
    expect(resolveGenres([28, 18], genres)).toEqual(['Acción', 'Drama'])
  })

  it('skips unknown ids and missing input', () => {
    expect(resolveGenres([28, 999], genres)).toEqual(['Acción'])
    expect(resolveGenres(undefined, genres)).toEqual([])
  })
})

describe('mapMovieToCandidate', () => {
  const genres = new Map<number, string>([[18, 'Drama']])

  it('normalizes a movie result', () => {
    const candidate = mapMovieToCandidate(
      {
        id: 157336,
        title: 'Interstellar',
        overview: 'Una misión interestelar.',
        poster_path: '/poster.jpg',
        backdrop_path: '/backdrop.jpg',
        genre_ids: [18],
        release_date: '2014-11-05',
        original_title: 'Interstellar',
        vote_average: 8.456,
        vote_count: 35000,
      },
      genres,
    )
    expect(candidate).toEqual({
      tmdbId: 157336,
      mediaType: 'movie',
      title: 'Interstellar',
      originalTitle: null,
      year: 2014,
      overview: 'Una misión interestelar.',
      posterPath: '/poster.jpg',
      backdropPath: '/backdrop.jpg',
      genres: ['Drama'],
      voteAverage: 8.5,
    })
  })

  it('keeps the original title only when it differs', () => {
    const candidate = mapMovieToCandidate(
      {
        id: 129,
        title: 'El viaje de Chihiro',
        original_title: '千と千尋の神隠し',
      },
      genres,
    )
    expect(candidate.originalTitle).toBe('千と千尋の神隠し')
  })

  it('reports no score while nobody has voted', () => {
    const candidate = mapMovieToCandidate(
      { id: 2, title: 'Estreno', vote_average: 0, vote_count: 0 },
      genres,
    )
    expect(candidate.voteAverage).toBeNull()
  })

  it('falls back to empty strings and nulls for missing fields', () => {
    const candidate = mapMovieToCandidate({ id: 1, name: 'Sin título' }, genres)
    expect(candidate.overview).toBe('')
    expect(candidate.posterPath).toBeNull()
    expect(candidate.year).toBeNull()
  })
})

describe('mapTvToCandidate', () => {
  it('uses name and first_air_date', () => {
    const candidate = mapTvToCandidate(
      {
        id: 1396,
        name: 'Breaking Bad',
        media_type: 'tv',
        first_air_date: '2008-01-20',
        genre_ids: [18],
      },
      new Map(),
    )
    expect(candidate.mediaType).toBe('tv')
    expect(candidate.title).toBe('Breaking Bad')
    expect(candidate.year).toBe(2008)
    expect(candidate.originalTitle).toBeNull()
  })

  it('uses original_name for series', () => {
    const candidate = mapTvToCandidate(
      {
        id: 71446,
        name: 'La casa de papel',
        original_name: 'La Casa de Papel',
      },
      new Map(),
    )
    expect(candidate.originalTitle).toBe('La Casa de Papel')
  })
})

describe('mapMultiToCandidate', () => {
  it('maps movies and tv, skipping people', () => {
    const genres = new Map<number, string>()
    const movie = mapMultiToCandidate(
      {
        id: 1,
        media_type: 'movie',
        title: 'Película',
        release_date: '2020-01-01',
      },
      genres,
    )
    const tv = mapMultiToCandidate(
      { id: 2, media_type: 'tv', name: 'Serie', first_air_date: '2021-01-01' },
      genres,
    )
    const person = mapMultiToCandidate(
      { id: 3, media_type: 'person', name: 'Alguien' },
      genres,
    )

    expect(movie?.mediaType).toBe('movie')
    expect(tv?.mediaType).toBe('tv')
    expect(person).toBeNull()
  })
})

describe('image urls', () => {
  it('builds poster and backdrop urls, handling nulls', () => {
    expect(posterUrl('/abc.jpg')).toBe(
      'https://image.tmdb.org/t/p/w500/abc.jpg',
    )
    expect(posterUrl(null)).toBeNull()
    expect(backdropUrl('/abc.jpg')).toBe(
      'https://image.tmdb.org/t/p/w1280/abc.jpg',
    )
  })
})
