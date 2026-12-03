import type { CatalogItem, Participation, TitleRow } from '@/lib/catalog'
import type { ReviewRow } from '@/lib/reviews'

let seq = 0

/** Minimal deterministic title for unit tests. */
export function makeTitle(overrides: Partial<TitleRow> = {}): TitleRow {
  seq += 1
  return {
    id: `title-${seq}`,
    tmdb_id: 1000 + seq,
    media_type: 'movie',
    title: `Title ${seq}`,
    year: 2020,
    overview: '',
    poster_path: null,
    backdrop_path: null,
    genres: [],
    original_title: null,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

/** Minimal catalog item for unit tests (own/partner state both null). */
export function makeItem(overrides: Partial<CatalogItem> = {}): CatalogItem {
  const base: CatalogItem = {
    title: makeTitle(),
    ownStatus: null,
    ownWatchedAt: null,
    ownRating: null,
    ownFavorite: false,
    ownScope: null,
    partnerStatus: null,
    partnerWatchedAt: null,
    partnerRating: null,
    partnerScope: null,
    ownUpdatedAt: null,
    partnerUpdatedAt: null,
    ownAddedAt: null,
    partnerAddedAt: null,
    sharedPosition: null,
    personalPosition: null,
    ownShared: null,
    ownPersonal: null,
    partnerShared: null,
  }
  return { ...base, ...overrides }
}

/** A participation in one list, pending unless overridden. */
export function makeParticipation(
  overrides: Partial<Participation> = {},
): Participation {
  return {
    status: 'watchlist',
    startedAt: null,
    completedAt: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

let sharedSeq = 0
let personalSeq = 0

/**
 * A title pending in Hogar, where the viewer takes part (the default when
 * someone adds something). Gets the next free Hogar position.
 */
export function makeSharedPending(
  overrides: Partial<CatalogItem> = {},
): CatalogItem {
  sharedSeq += 1
  return makeItem({
    ownStatus: 'watchlist',
    ownScope: 'shared',
    ownShared: makeParticipation(),
    sharedPosition: sharedSeq,
    ...overrides,
  })
}

/** A title pending only in the viewer's Para mí, at the next free position. */
export function makePersonalPending(
  overrides: Partial<CatalogItem> = {},
): CatalogItem {
  personalSeq += 1
  return makeItem({
    ownStatus: 'watchlist',
    ownScope: 'personal',
    ownPersonal: makeParticipation(),
    personalPosition: personalSeq,
    ...overrides,
  })
}

export function makeReview(
  userId: string,
  titleId: string,
  overrides: Partial<ReviewRow> = {},
): ReviewRow {
  return {
    user_id: userId,
    title_id: titleId,
    content: 'Me gustó mucho.',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}
