import { useState } from 'react'
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryOptions,
} from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import {
  getHousehold,
  getHouseholdProfiles,
  getUserProfile,
  updateDisplayName,
} from '@/lib/auth/local'
import type { HouseholdRow, ProfileRow } from '@/lib/auth/local'
import {
  addCandidateToList,
  addTitleToList,
  attachParticipations,
  buildCatalog,
  getCatalog,
  getCatalogWithoutScopes,
  getParticipations,
  getPersonalWatchlistOrder,
  getWatchlistOrder,
  removeTitleFromCatalog,
  removeTitleFromList,
  reorderPersonalWatchlist,
  reorderWatchlist,
  setFavorite,
  setListStatus,
  setRating,
} from '@/lib/catalog'
import type { StatusOptions, WatchScope, WatchStatus } from '@/lib/catalog'
import type { CatalogItem } from '@/lib/catalog'
import { applyStatusChange } from '@/lib/watchlist'
import {
  applyEpisodeChange,
  getProgressSeasons,
  indexProgress,
  setEpisodesWatched,
} from '@/lib/episode-progress'
import type { EpisodeInput, ProgressSeasonRow } from '@/lib/episode-progress'
import { fetchSeriesSummary, fetchTitleDetails } from '@/lib/tmdb/details'
import type { SeriesSummary } from '@/lib/tmdb/details'
import { describeListError } from '@/lib/list-messages'
import { toast } from '@/lib/toast'
import {
  fetchPopularRound,
  fetchRecommendationRound,
} from '@/lib/recommendations'
import type { RecommendationContext, Seed } from '@/lib/recommendations'
import type { TmdbMediaType } from '@/lib/tmdb/types'
import {
  applyOptimisticPositions,
  applyPendingOrder,
  attachWatchlistOrder,
} from '@/lib/catalog-order'
import { isMissingColumnError, isMissingTableError } from '@/lib/db-errors'
import {
  clearEpisodeRating,
  getEpisodeRatings,
  setEpisodeRating,
} from '@/lib/episodes'
import type { EpisodeRef } from '@/lib/episodes'
import { describeReorderError } from '@/lib/reorder-error'
import type { TitleCandidate } from '@/lib/tmdb/mapper'
import { searchTitles } from '@/lib/tmdb/search'
import type { SearchMediaType } from '@/lib/tmdb/search'
import {
  deleteReview,
  getAllReviews,
  getReviewsForTitle,
  saveReview,
} from '@/lib/reviews'
import { WATCHLIST_SCOPES, watchlistScopeLabel } from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'
import { fetchTonightRound } from '@/lib/watch'
import type { TonightMode } from '@/lib/watch'
import {
  addWatchSite,
  deleteWatchSite,
  getWatchSites,
  updateWatchSite,
} from '@/lib/watch-sites'
import type { WatchSiteInput } from '@/lib/watch-sites'

export const queryKeys = {
  profile: (userId: string) => ['profile', userId] as const,
  household: (householdId: string | undefined) =>
    ['household', householdId] as const,
  householdProfiles: (householdId: string | undefined) =>
    ['household_profiles', householdId] as const,
  catalog: (userId: string) => ['catalog', userId] as const,
  /**
   * Under the catalog key on purpose: the Realtime subscription that refreshes
   * the catalog when the partner changes something in Hogar refreshes this too.
   */
  episodeProgress: (userId: string) =>
    ['catalog', userId, 'episode_progress'] as const,
  seriesSummary: (tmdbId: number) => ['tmdb_series', tmdbId] as const,
  recommendations: (
    userId: string,
    context: RecommendationContext,
    mediaType: TmdbMediaType,
    firstRound: number,
  ) => ['recommendations', userId, context, mediaType, firstRound] as const,
  watchTonight: (mode: TonightMode, recentIds: string[], round: number) =>
    ['watch_tonight', mode, recentIds, round] as const,
  reviewForTitle: (titleId: string) => ['reviews', 'title', titleId] as const,
  reviews: () => ['reviews'] as const,
  episodeRatings: (titleId: string) =>
    ['episode_ratings', 'title', titleId] as const,
  watchSites: (userId: string) => ['watch_sites', userId] as const,
  seasonEpisodes: (tmdbId: number, seasonNumber: number) =>
    ['tmdb_season', tmdbId, seasonNumber] as const,
  titleSearch: (query: string, mediaType: SearchMediaType, page: number) =>
    ['title_search', mediaType, query.trim(), page] as const,
}

/**
 * Returns the profile for the signed-in user. Disabled while loading auth
 * or for unauthenticated users so no request fires before a session exists.
 */
export function useMyProfile(user?: User | null) {
  return useQuery({
    queryKey: queryKeys.profile(user?.id ?? ''),
    queryFn: async () => {
      if (!user?.id) throw new Error('Sesión no iniciada.')
      const { data, error } = await getUserProfile(user.id)
      if (error) throw error
      return data
    },
    enabled: user?.id != null,
    staleTime: 5 * 60 * 1000,
  })
}

/**
 * The lists the viewer has. Hogar only exists once they create or join a
 * household; while the profile loads it is left out rather than flashed, and if
 * the profile cannot be read it stays, so a member never loses access to it.
 */
export function useListScopes(user?: User | null): WatchlistScope[] {
  const { data, isError } = useMyProfile(user)
  const hasHousehold = data ? data.household_id != null : isError
  return hasHousehold ? WATCHLIST_SCOPES : PERSONAL_ONLY
}

const PERSONAL_ONLY: WatchlistScope[] = ['personal']

export function useHousehold(householdId?: string | null) {
  return useQuery({
    queryKey: queryKeys.household(householdId ?? undefined),
    queryFn: async () => {
      const { data, error } = await getHousehold(householdId!)
      if (error) throw error
      return data
    },
    enabled: householdId != null,
    staleTime: 5 * 60 * 1000,
  })
}

export function useHouseholdProfiles(householdId?: string | null) {
  return useQuery({
    queryKey: queryKeys.householdProfiles(householdId ?? undefined),
    queryFn: async () => {
      const { data, error } = await getHouseholdProfiles(householdId!)
      if (error) throw error
      return data ?? []
    },
    enabled: householdId != null,
    staleTime: 30 * 1000,
  })
}

export interface HouseholdContext {
  profile: ProfileRow | null
  household: HouseholdRow | null
  members: ProfileRow[]
  secondMember: ProfileRow | null
  isLoading: boolean
  isError: boolean
}

/**
 * Aggregates the signed-in user's profile, their household and household
 * members. Centralizes these queries so individual components never repeat
 * them. `secondMember` is null until the second user joins. Without a household
 * the viewer is the only member, so their name and activity still show.
 */
export function useHouseholdContext(user?: User | null): HouseholdContext {
  const profileQuery = useMyProfile(user)
  const householdId = profileQuery.data?.household_id ?? null

  const householdQuery = useHousehold(householdId)
  const membersQuery = useHouseholdProfiles(householdId)

  const profile = profileQuery.data ?? null
  const members =
    membersQuery.data ?? (profile && !householdId ? [profile] : [])
  const secondMember = members.find((member) => member.id !== user?.id) ?? null

  return {
    profile,
    household: householdQuery.data ?? null,
    members,
    secondMember,
    isLoading:
      profileQuery.isLoading ||
      householdQuery.isLoading ||
      membersQuery.isLoading,
    isError:
      profileQuery.isError || householdQuery.isError || membersQuery.isError,
  }
}

/**
 * Fetches the household catalog (title + own/partner state) for the signed-in
 * user. RLS restricts reads to the viewer's and their partner's rows.
 */
export function useCatalog(user?: User | null) {
  const queryKey = queryKeys.catalog(user?.id ?? '')
  const userId = user?.id
  return useQuery({
    queryKey,
    queryFn: async () => {
      if (!userId) throw new Error('Sesión no iniciada.')
      const rows = await getCatalogRows(userId)
      return buildCatalogWithOrder(rows)
    },
    enabled: userId != null,
    staleTime: 30 * 1000,
  })
}

interface OrderRow {
  title_id: string
  position: number
}

async function getCatalogRows(userId: string): Promise<{
  items: CatalogItem[]
  sharedOrder: OrderRow[]
  personalOrder: OrderRow[]
}> {
  const [
    sharedOrderQuery,
    personalOrderQuery,
    participationsQuery,
    catalogQuery,
  ] = await Promise.all([
    getWatchlistOrder(),
    getPersonalWatchlistOrder(),
    getParticipations(),
    getCatalog(),
  ])

  // A database that has not run the per-list migration has no participations:
  // the lists still work from the order tables, without per-list statuses.
  if (
    participationsQuery.error &&
    !isMissingTableError(participationsQuery.error, 'watch_progress')
  ) {
    throw participationsQuery.error
  }
  const participations = participationsQuery.data ?? []

  const { data: sharedOrder, error: sharedOrderError } = sharedOrderQuery
  if (sharedOrderError) throw sharedOrderError

  // A database that has not run the watchlist-scopes migration has no
  // personal queue; degrade to an empty one instead of failing the catalog.
  if (
    personalOrderQuery.error &&
    !isMissingTableError(personalOrderQuery.error, 'personal_watchlist_order')
  ) {
    throw personalOrderQuery.error
  }
  const personalOrder = personalOrderQuery.data ?? []

  let rows = catalogQuery.data
  if (catalogQuery.error) {
    // Older database without `watch_scope`: retry without it and treat every
    // state as 'shared', which is how the app behaved before scopes existed.
    if (!isMissingColumnError(catalogQuery.error, 'watch_scope')) {
      throw catalogQuery.error
    }
    const legacyQuery = await getCatalogWithoutScopes()
    if (legacyQuery.error) throw legacyQuery.error
    rows = (legacyQuery.data ?? []).map((row) => ({
      ...row,
      watch_scope: 'shared' as const,
    }))
  }

  return {
    items: attachParticipations(
      buildCatalog(rows ?? [], userId),
      participations,
      userId,
    ),
    sharedOrder: sharedOrder ?? [],
    personalOrder,
  }
}

/**
 * Attaches both queue positions and returns the catalog sorted by the shared
 * queue first. Each queue keeps its own positions, so attaching one never
 * disturbs the other.
 */
function buildCatalogWithOrder({
  items,
  sharedOrder,
  personalOrder,
}: {
  items: CatalogItem[]
  sharedOrder: OrderRow[]
  personalOrder: OrderRow[]
}): CatalogItem[] {
  const withShared = attachWatchlistOrder(items, sharedOrder, 'shared')
  return attachWatchlistOrder(withShared, personalOrder, 'personal')
}

export function useCatalogMutations(user?: User | null): {
  add: ReturnType<typeof useAddCandidateMutation>
  queue: ReturnType<typeof useAddToListMutation>
  setStatus: ReturnType<typeof useSetStatusMutation>
  removeFromList: ReturnType<typeof useRemoveFromListMutation>
  rate: ReturnType<typeof useRateMutation>
  favorite: ReturnType<typeof useFavoriteMutation>
  remove: ReturnType<typeof useRemoveTitleMutation>
  reorderShared: ReturnType<typeof useReorderWatchlistMutation>
  reorderPersonal: ReturnType<typeof useReorderPersonalMutation>
} {
  const queryClient = useQueryClient()
  const userId = user?.id
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['catalog'] })
  }
  return {
    add: useAddCandidateMutation(userId, invalidate),
    queue: useAddToListMutation(userId, invalidate),
    setStatus: useSetStatusMutation(userId, queryClient),
    removeFromList: useRemoveFromListMutation(userId, invalidate),
    rate: useRateMutation(userId, invalidate),
    favorite: useFavoriteMutation(userId, invalidate),
    remove: useRemoveTitleMutation(userId, invalidate),
    reorderShared: useReorderWatchlistMutation(userId, queryClient),
    reorderPersonal: useReorderPersonalMutation(userId, queryClient),
  }
}

/** Adds a TMDB result to the end of a list (get-or-create, never duplicated). */
function useAddCandidateMutation(
  userId: string | undefined,
  onSuccess: () => void,
) {
  return useMutation({
    mutationFn: ({
      candidate,
      scope = 'shared',
    }: {
      candidate: TitleCandidate
      scope?: WatchScope
    }) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return addCandidateToList(candidate, userId, scope)
    },
    onSuccess,
  })
}

/** Adds a title already in the catalog to the end of a list. */
function useAddToListMutation(
  userId: string | undefined,
  onSuccess: () => void,
) {
  return useMutation({
    mutationFn: ({
      titleId,
      scope,
    }: {
      titleId: string
      scope: WatchScope
    }) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return addTitleToList(userId, titleId, scope)
    },
    onSuccess,
  })
}

export interface SetStatusVariables extends StatusOptions {
  titleId: string
  scope: WatchScope
  status: WatchStatus
}

/**
 * Changes the viewer's status in one list. Optimistic: the card changes (and
 * leaves the list when that is what will happen) at once, and everything goes
 * back if the server refuses.
 */
function useSetStatusMutation(
  userId: string | undefined,
  queryClient: ReturnType<typeof useQueryClient>,
) {
  return useMutation({
    mutationFn: ({
      titleId,
      scope,
      status,
      ...options
    }: SetStatusVariables) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return setListStatus(userId, titleId, scope, status, options)
    },
    onMutate: async ({ titleId, scope, status }) => {
      const queryKey = queryKeys.catalog(userId ?? '')
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<CatalogItem[]>(queryKey)
      if (previous) {
        queryClient.setQueryData(
          queryKey,
          applyStatusChange(previous, titleId, scope, status),
        )
      }
      return { previous }
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(
          queryKeys.catalog(userId ?? ''),
          context.previous,
        )
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['catalog'] })
    },
  })
}

function useRemoveFromListMutation(
  userId: string | undefined,
  onSuccess: () => void,
) {
  return useMutation({
    mutationFn: ({
      titleId,
      scope,
    }: {
      titleId: string
      scope: WatchScope
    }) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return removeTitleFromList(userId, titleId, scope)
    },
    onSuccess,
  })
}

function useRateMutation(userId: string | undefined, onSuccess: () => void) {
  return useMutation({
    mutationFn: ({
      titleId,
      rating,
    }: {
      titleId: string
      rating: number | null
    }) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return setRating(userId, titleId, rating)
    },
    onSuccess,
  })
}

/**
 * Just the favorite toggle. Every card has one, and `useCatalogMutations`
 * would set up all the catalog mutations once per card.
 */
export function useToggleFavorite(user?: User | null) {
  const queryClient = useQueryClient()
  return useFavoriteMutation(user?.id, () => {
    void queryClient.invalidateQueries({ queryKey: ['catalog'] })
  })
}

function useFavoriteMutation(
  userId: string | undefined,
  onSuccess: () => void,
) {
  return useMutation({
    mutationFn: ({
      titleId,
      favorite,
    }: {
      titleId: string
      favorite: boolean
    }) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return setFavorite(userId, titleId, favorite)
    },
    onSuccess,
  })
}

/**
 * Removes the caller's own state for a title. Also invalidates reviews
 * because the title may have been fully removed (orphaned), which deletes
 * its review rows as well.
 */
function useRemoveTitleMutation(
  userId: string | undefined,
  onSuccess: () => void,
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (titleId: string) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return removeTitleFromCatalog(titleId)
    },
    onSuccess: (removed) => {
      onSuccess()
      void queryClient.invalidateQueries({ queryKey: ['episode_ratings'] })
      if (removed) {
        void queryClient.invalidateQueries({ queryKey: ['reviews'] })
      }
    },
  })
}

type TitleSearchKey = ReturnType<typeof queryKeys.titleSearch>

/**
 * Query options for a TMDB search, kept separate from the hook so the
 * behaviour under fast typing can be tested without React:
 *
 * - Each (type, query, page) has its own cache entry, so a slow response for
 *   an old query can never overwrite the results of the current one, whatever
 *   order the responses arrive in.
 * - The query function forwards TanStack Query's `signal`: when the key
 *   changes the superseded request is aborted at the `fetch` level.
 * - Repeating a search within a minute is served from cache (no request).
 * - Changing page keeps the previous page on screen until the new one arrives;
 *   a different query never shows the previous query's results.
 */
export function titleSearchOptions(
  query: string,
  options: { mediaType?: SearchMediaType; page?: number } = {},
): UseQueryOptions<
  Awaited<ReturnType<typeof searchTitles>>,
  Error,
  Awaited<ReturnType<typeof searchTitles>>,
  TitleSearchKey
> {
  const mediaType = options.mediaType ?? 'all'
  const page = options.page ?? 1
  const queryKey = queryKeys.titleSearch(query, mediaType, page)
  return {
    queryKey,
    queryFn: ({ signal }) => searchTitles(query, { mediaType, page, signal }),
    enabled: query.trim().length > 0,
    staleTime: 60 * 1000,
    placeholderData: (previous, previousQuery) => {
      const previousKey = previousQuery?.queryKey
      return previousKey &&
        previousKey[1] === queryKey[1] &&
        previousKey[2] === queryKey[2]
        ? previous
        : undefined
    },
  }
}

/**
 * Debounced TMDB search results. Disabled until the query has content; the
 * caller owns the debounce and page state.
 */
export function useTitleSearch(
  query: string,
  options: { mediaType?: SearchMediaType; page?: number } = {},
) {
  return useQuery(titleSearchOptions(query, options))
}

/**
 * Household reviews for one title. Shared by the reviews section and cached;
 * RLS returns only the signed-in user's reviews plus the partner's.
 */
export function useTitleReviews(titleId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.reviewForTitle(titleId ?? ''),
    queryFn: async () => {
      const { data, error } = await getReviewsForTitle(titleId!)
      if (error) throw error
      return data ?? []
    },
    enabled: titleId != null,
    staleTime: 30 * 1000,
  })
}

/**
 * Episode ratings for one title (viewer + partner). The query is kept enabled
 * only when a local title id exists, and it fails softly if the database has
 * not run the episode-ratings migration yet.
 */
export function useEpisodeRatings(titleId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.episodeRatings(titleId ?? ''),
    queryFn: async () => {
      const { data, error } = await getEpisodeRatings(titleId!)
      if (error) throw error
      return data ?? []
    },
    enabled: titleId != null,
    staleTime: 30 * 1000,
  })
}

export function useEpisodeRatingMutations(user?: User | null): {
  rate: ReturnType<typeof useRateEpisodeMutation>
  clear: ReturnType<typeof useClearEpisodeRatingMutation>
  isPending: boolean
} {
  const queryClient = useQueryClient()
  const userId = user?.id
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['episode_ratings'] })
  }
  const rate = useRateEpisodeMutation(userId, invalidate)
  const clear = useClearEpisodeRatingMutation(userId, invalidate)
  return {
    rate,
    clear,
    isPending: rate.isPending || clear.isPending,
  }
}

/**
 * All household reviews. Used to derive stats (review counts per user) with a
 * single query instead of hundreds of individual requests.
 */
export function useAllReviews(user?: User | null) {
  return useQuery({
    queryKey: queryKeys.reviews(),
    queryFn: async () => {
      const { data, error } = await getAllReviews()
      if (error) throw error
      return data ?? []
    },
    enabled: user?.id != null,
    staleTime: 30 * 1000,
  })
}

export function useReviewMutations(user?: User | null): {
  save: ReturnType<typeof useSaveReviewMutation>
  remove: ReturnType<typeof useDeleteReviewMutation>
} {
  const queryClient = useQueryClient()
  const userId = user?.id
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['reviews'] })
  }
  return {
    save: useSaveReviewMutation(userId, invalidate),
    remove: useDeleteReviewMutation(userId, invalidate),
  }
}

function useSaveReviewMutation(
  userId: string | undefined,
  onSuccess: () => void,
) {
  return useMutation({
    mutationFn: ({
      titleId,
      content,
    }: {
      titleId: string
      content: string
    }) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return saveReview(userId, titleId, content)
    },
    onSuccess,
  })
}

function useDeleteReviewMutation(
  userId: string | undefined,
  onSuccess: () => void,
) {
  return useMutation({
    mutationFn: (titleId: string) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return deleteReview(userId, titleId)
    },
    onSuccess,
  })
}

function useRateEpisodeMutation(
  userId: string | undefined,
  onSuccess: () => void,
) {
  return useMutation({
    mutationFn: ({
      titleId,
      episode,
      rating,
    }: {
      titleId: string
      episode: EpisodeRef
      rating: number
    }) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return setEpisodeRating(userId, titleId, episode, rating)
    },
    onSuccess,
  })
}

function useClearEpisodeRatingMutation(
  userId: string | undefined,
  onSuccess: () => void,
) {
  return useMutation({
    mutationFn: ({
      titleId,
      tmdbEpisodeId,
    }: {
      titleId: string
      tmdbEpisodeId: number
    }) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return clearEpisodeRating(userId, titleId, tmdbEpisodeId)
    },
    onSuccess,
  })
}

/**
 * Reorders one of the pending queues. Optimistic update with rollback on error:
 * the visible array and the position numbers both move immediately, and both go
 * back if the server rejects the list.
 */
function useReorderQueueMutation(
  userId: string | undefined,
  queryClient: ReturnType<typeof useQueryClient>,
  scope: WatchlistScope,
) {
  const [error, setError] = useState<string | null>(null)
  const persist =
    scope === 'shared' ? reorderWatchlist : reorderPersonalWatchlist

  const mutation = useMutation({
    mutationFn: (orderedTitleIds: string[]) => {
      if (!userId) throw new Error('Sesión no iniciada.')
      return persist(orderedTitleIds)
    },
    onMutate: async (orderedTitleIds) => {
      const queryKey = queryKeys.catalog(userId ?? '')
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<CatalogItem[]>(queryKey)
      if (previous) {
        // Rewrite both the array order and the queue positions, so the number
        // shown on each card matches what was just submitted.
        queryClient.setQueryData(
          queryKey,
          applyOptimisticPositions(
            applyPendingOrder(previous, orderedTitleIds),
            orderedTitleIds,
            scope,
          ),
        )
      }
      return { previous }
    },
    onError: (err, _ordered, context) => {
      if (context?.previous) {
        queryClient.setQueryData(
          queryKeys.catalog(userId ?? ''),
          context.previous,
        )
      }
      setError(describeReorderError(err))
    },
    onSuccess: () => setError(null),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['catalog'] })
    },
  })

  return { ...mutation, errorMessage: error, clearError: () => setError(null) }
}

function useReorderWatchlistMutation(
  userId: string | undefined,
  queryClient: ReturnType<typeof useQueryClient>,
) {
  return useReorderQueueMutation(userId, queryClient, 'shared')
}

function useReorderPersonalMutation(
  userId: string | undefined,
  queryClient: ReturnType<typeof useQueryClient>,
) {
  return useReorderQueueMutation(userId, queryClient, 'personal')
}

type ProgressIndex = ReturnType<typeof indexProgress>

/**
 * Every card reads the index, so it is built once per response and shared
 * instead of once per card and render. Entries go away with their response.
 */
const progressIndexes = new WeakMap<
  ProgressSeasonRow[],
  { userId: string; index: ProgressIndex }
>()

export function sharedProgressIndex(
  rows: ProgressSeasonRow[],
  userId: string,
): ProgressIndex {
  const cached = progressIndexes.get(rows)
  if (cached?.userId === userId) return cached.index
  const index = indexProgress(rows, userId)
  progressIndexes.set(rows, { userId, index })
  return index
}

/**
 * Episode progress the viewer can read (theirs, and the partner's Hogar),
 * indexed by title. One request for the whole catalog.
 */
export function useEpisodeProgress(user?: User | null) {
  const userId = user?.id
  return useQuery({
    queryKey: queryKeys.episodeProgress(userId ?? ''),
    queryFn: getProgressSeasons,
    enabled: Boolean(userId),
    staleTime: 30 * 1000,
    select: (rows: ProgressSeasonRow[]) =>
      sharedProgressIndex(rows, userId ?? ''),
  })
}

/**
 * Seasons and air state of a series (TMDB, cached for an hour): enough to turn
 * watched episodes into a percentage and a next episode on a card.
 */
export function useSeriesSummary(tmdbId: number | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.seriesSummary(tmdbId ?? 0),
    queryFn: () => fetchSeriesSummary(tmdbId!),
    enabled: enabled && tmdbId != null,
    staleTime: 60 * 60 * 1000,
    gcTime: 2 * 60 * 60 * 1000,
  })
}

/** Everything TMDB knows about a title, asked for when its page opens. */
export function useTitleDetails(
  tmdbId: number | undefined,
  mediaType: TmdbMediaType | undefined,
) {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: ['tmdb_details', tmdbId, mediaType],
    queryFn: async () => {
      const details = await fetchTitleDetails(tmdbId!, mediaType!)
      // The cards' light series summary is part of these details: cache it so
      // the lists do not ask TMDB again for this series.
      if (mediaType === 'tv') {
        queryClient.setQueryData(queryKeys.seriesSummary(tmdbId!), {
          seasons: details.seasons,
          lastAired: details.lastAired,
          nextToAir: details.nextToAir,
          inProduction: details.inProduction,
        } satisfies SeriesSummary)
      }
      return details
    },
    enabled: tmdbId != null && mediaType != null,
    staleTime: 10 * 60 * 1000,
  })
}

/** Adds a TMDB title to a list and tells the user how it went. */
export function useAddCandidate(user?: User | null) {
  const queryClient = useQueryClient()
  const mutation = useAddCandidateMutation(user?.id, () => {
    void queryClient.invalidateQueries({ queryKey: ['catalog'] })
  })
  return {
    isPending: mutation.isPending,
    /** The title being added right now, if any. */
    adding: mutation.isPending ? mutation.variables.candidate : null,
    add: (candidate: TitleCandidate, scope: WatchlistScope) =>
      mutation.mutate(
        { candidate, scope },
        {
          onSuccess: () =>
            toast({
              title: `Añadido al final de ${watchlistScopeLabel(scope)}`,
              description: candidate.title,
            }),
          onError: (error) =>
            toast({
              title: `No se pudo añadir a ${watchlistScopeLabel(scope)}`,
              description: describeListError(error, candidate.title),
              variant: 'destructive',
            }),
        },
      ),
  }
}

export function useUpdateDisplayName(user?: User | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (name: string) => {
      if (!user) throw new Error('Sesión no iniciada.')
      const { error } = await updateDisplayName(user.id, name)
      if (error) throw error
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['profile'] }),
        queryClient.invalidateQueries({ queryKey: ['household_profiles'] }),
      ]),
  })
}

export interface EpisodeMarkVariables {
  titleId: string
  scope: WatchScope
  episodes: EpisodeInput[]
  watched: boolean
  /** Also mark the title watched («marcar toda la serie»). */
  finish?: boolean
}

/**
 * Marks or unmarks the viewer's own episodes. Optimistic on both the progress
 * and the card status (a pending title starts «Viendo» with its first episode);
 * everything rolls back if the server refuses.
 */
export function useEpisodeProgressMutation(user?: User | null) {
  const queryClient = useQueryClient()
  const userId = user?.id ?? ''
  return useMutation({
    mutationFn: ({
      titleId,
      scope,
      episodes,
      watched,
      finish,
    }: EpisodeMarkVariables) =>
      setEpisodesWatched(titleId, scope, episodes, watched, finish),
    onMutate: async ({ titleId, scope, episodes, watched, finish }) => {
      const progressKey = queryKeys.episodeProgress(userId)
      const catalogKey = queryKeys.catalog(userId)
      await queryClient.cancelQueries({ queryKey: catalogKey })
      const previousProgress =
        queryClient.getQueryData<ProgressSeasonRow[]>(progressKey)
      const previousCatalog =
        queryClient.getQueryData<CatalogItem[]>(catalogKey)

      if (previousProgress) {
        queryClient.setQueryData(
          progressKey,
          applyEpisodeChange(
            previousProgress,
            userId,
            titleId,
            scope,
            episodes,
            watched,
          ),
        )
      }
      if (previousCatalog && watched) {
        const item = previousCatalog.find((entry) => entry.title.id === titleId)
        const current = scope === 'shared' ? item?.ownShared : item?.ownPersonal
        if (finish) {
          queryClient.setQueryData(
            catalogKey,
            applyStatusChange(previousCatalog, titleId, scope, 'watched'),
          )
        } else if (current?.status === 'watchlist') {
          queryClient.setQueryData(
            catalogKey,
            applyStatusChange(previousCatalog, titleId, scope, 'watching'),
          )
        }
      }
      return { previousProgress, previousCatalog }
    },
    onError: (_error, _variables, context) => {
      if (context?.previousProgress) {
        queryClient.setQueryData(
          queryKeys.episodeProgress(userId),
          context.previousProgress,
        )
      }
      if (context?.previousCatalog) {
        queryClient.setQueryData(
          queryKeys.catalog(userId),
          context.previousCatalog,
        )
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['catalog'] })
    },
  })
}

/** «Dónde ver»: the pages everyone has added. */
export function useWatchSites(user?: User | null) {
  const userId = user?.id
  return useQuery({
    queryKey: queryKeys.watchSites(userId ?? ''),
    queryFn: getWatchSites,
    enabled: userId != null,
    staleTime: 30 * 1000,
  })
}

export function useWatchSiteMutations() {
  const queryClient = useQueryClient()
  const onSettled = () =>
    queryClient.invalidateQueries({ queryKey: ['watch_sites'] })
  return {
    add: useMutation({ mutationFn: addWatchSite, onSettled }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: WatchSiteInput }) =>
        updateWatchSite(id, input),
      onSettled,
    }),
    remove: useMutation({ mutationFn: deleteWatchSite, onSettled }),
  }
}

/** How many rounds «Ver más» can chain before asking for «Otras sugerencias». */
const MAX_ROUNDS = 6

/**
 * Suggestions for one context and media type, one TMDB round per page. The
 * seeds and the exclusions are read when a round is fetched rather than being
 * part of the key: adding a suggestion to a list must not reshuffle what is on
 * screen (the added title just disappears, see `visibleSuggestions`).
 * `firstRound` changes with «Otras sugerencias», which starts from new seeds.
 * With no seeds yet (a new user), a round is what is popular this week.
 */
export function useRecommendations(options: {
  user?: User | null
  context: RecommendationContext
  mediaType: TmdbMediaType
  firstRound: number
  seeds: () => Seed[]
  excluded: () => ReadonlySet<string>
}) {
  const userId = options.user?.id ?? ''
  return useInfiniteQuery({
    queryKey: queryKeys.recommendations(
      userId,
      options.context,
      options.mediaType,
      options.firstRound,
    ),
    queryFn: ({ pageParam }) => {
      const seeds = options.seeds()
      return seeds.length > 0
        ? fetchRecommendationRound(
            seeds,
            options.mediaType,
            pageParam,
            options.excluded(),
          )
        : fetchPopularRound(options.mediaType, pageParam, options.excluded())
    },
    initialPageParam: options.firstRound,
    getNextPageParam: (_last, pages, lastParam) =>
      pages.length < MAX_ROUNDS ? lastParam + 1 : undefined,
    enabled: Boolean(userId),
    staleTime: 30 * 60 * 1000,
    retry: 1,
  })
}

/** New titles for «¿Qué vemos hoy?»; the `list` mode needs no request. */
export function useWatchTonight(
  mode: TonightMode,
  recent: CatalogItem[],
  round: number,
  enabled: boolean,
) {
  return useQuery({
    queryKey: queryKeys.watchTonight(
      mode,
      recent.map((item) => item.title.id),
      round,
    ),
    queryFn: () =>
      mode === 'list' ? [] : fetchTonightRound(mode, recent, round),
    enabled: enabled && mode !== 'list',
    staleTime: 60 * 60 * 1000,
    retry: 1,
  })
}
