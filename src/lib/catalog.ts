import { isMissingFunctionError } from '@/lib/db-errors'
import { supabase } from '@/lib/supabase'
import type { Database } from '@/types/database'
import type { TitleCandidate } from '@/lib/tmdb/mapper'

export type TitleRow = Database['public']['Tables']['titles']['Row']
export type TitleStateRow =
  Database['public']['Tables']['user_title_state']['Row']
export type WatchStatus = Database['public']['Enums']['watch_status']
export type WatchScope = Database['public']['Enums']['watch_scope']
export type WatchlistOrderRow =
  Database['public']['Tables']['household_watchlist_order']['Row']

export type WatchProgressRow =
  Database['public']['Tables']['watch_progress']['Row']

/**
 * One member's participation in one list for a title: whether they still have
 * it pending, are watching it or finished it there. Hogar and Para mí each have
 * their own, so finishing a title in one list never changes the other.
 */
export interface Participation {
  status: WatchStatus
  startedAt: string | null
  /** Last time it was finished in this list; kept when it is queued again. */
  completedAt: string | null
  updatedAt: string
}

/** Catalog entry joined with the viewer's and their partner's state. */
export interface CatalogItem {
  title: TitleRow
  ownStatus: WatchStatus | null
  ownWatchedAt: string | null
  ownRating: number | null
  ownFavorite: boolean
  /**
   * Which pending queue this member's row belongs to. Only meaningful while
   * `ownStatus === 'watchlist'`; null when the member has no row, and left as
   * the stored value (default 'shared') otherwise.
   */
  ownScope: WatchScope | null
  partnerStatus: WatchStatus | null
  partnerWatchedAt: string | null
  partnerRating: number | null
  /** Same contract as `ownScope`, for the partner. */
  partnerScope: WatchScope | null
  ownUpdatedAt: string | null
  partnerUpdatedAt: string | null
  /**
   * When this member brought the title into their collection: the creation
   * time of their `user_title_state` row. Unlike `titles.created_at`, which is
   * global across households, this is the household's own incorporation date.
   */
  ownAddedAt: string | null
  /** Same as `ownAddedAt`, for the partner (null when hidden or absent). */
  partnerAddedAt: string | null
  /**
   * Position in the shared household queue (1..N), or null when the title is
   * not in it. Assigned by the client after fetching the household order.
   */
  sharedPosition: number | null
  /**
   * Position in the viewer's own personal queue (1..N), or null when absent.
   * Independent from `sharedPosition`: a title can hold a position in both.
   */
  personalPosition: number | null
  /** The viewer's participation in Hogar (null: not taking part). */
  ownShared: Participation | null
  /** The viewer's participation in Para mí (null: not taking part). */
  ownPersonal: Participation | null
  /**
   * The partner's participation in Hogar. Their Para mí is private and never
   * reaches this client.
   */
  partnerShared: Participation | null
}

/** Rows of the shared household watchlist order (RLS filters to own household). */
export function getWatchlistOrder() {
  return supabase
    .from('household_watchlist_order')
    .select('household_id, title_id, position')
    .order('position', { ascending: true })
}

/** Rows of the caller's personal watchlist order (RLS filters to own user). */
export function getPersonalWatchlistOrder() {
  return supabase
    .from('personal_watchlist_order')
    .select('user_id, title_id, position')
    .order('position', { ascending: true })
}

interface JoinedStateRow {
  user_id: string
  watch_status: WatchStatus | null
  watch_scope: WatchScope
  watched_at: string | null
  rating: number | null
  is_favorite: boolean
  updated_at: string | null
  /** Optional so older callers and fixtures without it still type-check. */
  created_at?: string | null
  title: TitleRow
}

/**
 * Derives "watched by both" in memory: groups the household's state rows by
 * title and splits them between the viewer and their partner.
 *
 * Grouping is keyed on `title.id`, not `tmdb_id`: a movie and a series can
 * share a TMDB id, and keying on it merged two different entries into one and
 * dropped one of them from the catalog.
 */
export function buildCatalog(
  rows: JoinedStateRow[],
  userId: string,
): CatalogItem[] {
  const ownByTitle = new Map<string, JoinedStateRow>()
  const partnerByTitle = new Map<string, JoinedStateRow>()
  for (const row of rows) {
    const bucket = row.user_id === userId ? ownByTitle : partnerByTitle
    if (!bucket.has(row.title.id)) {
      bucket.set(row.title.id, row)
    }
  }
  const seen = new Set<string>()
  const items: CatalogItem[] = []
  for (const row of rows) {
    const titleId = row.title.id
    if (seen.has(titleId)) continue
    seen.add(titleId)
    const own = ownByTitle.get(titleId)
    const partner = partnerByTitle.get(titleId)
    items.push({
      title: row.title,
      ownStatus: own?.watch_status ?? null,
      ownWatchedAt: own?.watched_at ?? null,
      ownRating: own?.rating ?? null,
      ownFavorite: own?.is_favorite ?? false,
      ownScope: own?.watch_scope ?? null,
      partnerStatus: partner?.watch_status ?? null,
      partnerWatchedAt: partner?.watched_at ?? null,
      partnerRating: partner?.rating ?? null,
      partnerScope: partner?.watch_scope ?? null,
      ownUpdatedAt: own?.updated_at ?? null,
      partnerUpdatedAt: partner?.updated_at ?? null,
      ownAddedAt: own?.created_at ?? null,
      partnerAddedAt: partner?.created_at ?? null,
      sharedPosition: null,
      personalPosition: null,
      ownShared: null,
      ownPersonal: null,
      partnerShared: null,
    })
  }
  return items
}

/** Participations visible to the viewer: their own and the partner's Hogar. */
export function getParticipations() {
  return supabase
    .from('watch_progress')
    .select(
      'user_id, title_id, scope, status, started_at, completed_at, updated_at',
    )
}

type ParticipationRow = Pick<
  WatchProgressRow,
  | 'user_id'
  | 'title_id'
  | 'scope'
  | 'status'
  | 'started_at'
  | 'completed_at'
  | 'updated_at'
>

export function toParticipation(row: ParticipationRow): Participation {
  return {
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
  }
}

/**
 * Puts each participation on its catalog item. The partner's Para mí never
 * arrives (RLS), and is ignored even if a row did.
 */
export function attachParticipations(
  items: CatalogItem[],
  rows: ParticipationRow[],
  userId: string,
): CatalogItem[] {
  const byTitle = new Map<string, ParticipationRow[]>()
  for (const row of rows) {
    const list = byTitle.get(row.title_id) ?? []
    list.push(row)
    byTitle.set(row.title_id, list)
  }
  return items.map((item) => {
    const mine = byTitle.get(item.title.id)
    if (!mine) return item
    const find = (own: boolean, scope: WatchScope) => {
      const row = mine.find(
        (entry) => (entry.user_id === userId) === own && entry.scope === scope,
      )
      return row ? toParticipation(row) : null
    }
    return {
      ...item,
      ownShared: find(true, 'shared'),
      ownPersonal: find(true, 'personal'),
      partnerShared: find(false, 'shared'),
    }
  })
}

/** The viewer's participation in one list. */
export function ownParticipation(
  item: CatalogItem,
  scope: WatchScope,
): Participation | null {
  return scope === 'shared' ? item.ownShared : item.ownPersonal
}

export const watchedByBoth = (item: CatalogItem): boolean =>
  item.ownStatus === 'watched' && item.partnerStatus === 'watched'

/**
 * When the household incorporated the title: the earliest visible member row.
 * Falls back to the global `titles.created_at` only when no row carries a date
 * (a schema without `created_at` in the select), so the value is always set.
 *
 * This is about *when* something was added. It has nothing to do with queue
 * priority, which lives in `sharedPosition` / `personalPosition`.
 */
export function addedAtOf(item: CatalogItem): string {
  const dates = [item.ownAddedAt, item.partnerAddedAt].filter(
    (value): value is string => value != null,
  )
  if (dates.length === 0) return item.title.created_at
  return dates.reduce((earliest, value) =>
    value.localeCompare(earliest) < 0 ? value : earliest,
  )
}

/** Fetches the household catalog (RLS filters to viewer + partner rows). */
export function getCatalog() {
  return supabase
    .from('user_title_state')
    .select(
      'user_id, watch_status, watch_scope, watched_at, rating, is_favorite, created_at, updated_at, title:titles(*)',
    )
    .order('created_at', { ascending: false })
}

/**
 * Same catalog query without `watch_scope`, for databases that have not run the
 * watchlist-scopes migration yet. The caller defaults every row to 'shared',
 * which is exactly the behaviour before scopes existed.
 */
export function getCatalogWithoutScopes() {
  return supabase
    .from('user_title_state')
    .select(
      'user_id, watch_status, watched_at, rating, is_favorite, created_at, updated_at, title:titles(*)',
    )
    .order('created_at', { ascending: false })
}

/**
 * Race-safe get-or-create of the shared title row. Sends the original title
 * when TMDB has one, so the local search can find it later; a database without
 * that migration still has the 8-argument function, so retry without it rather
 * than failing the add.
 */
async function getOrCreateTitle(candidate: TitleCandidate) {
  const args = {
    p_tmdb_id: candidate.tmdbId,
    p_media_type: candidate.mediaType,
    p_title: candidate.title,
    p_year: candidate.year as number,
    p_overview: candidate.overview,
    p_poster_path: candidate.posterPath as string,
    p_backdrop_path: candidate.backdropPath as string,
    p_genres: candidate.genres,
  }
  if (!candidate.originalTitle) {
    return supabase.rpc('get_or_create_title', args)
  }
  const result = await supabase.rpc('get_or_create_title', {
    ...args,
    p_original_title: candidate.originalTitle,
  })
  if (
    result.error &&
    isMissingFunctionError(result.error, 'get_or_create_title')
  ) {
    return supabase.rpc('get_or_create_title', args)
  }
  return result
}

/**
 * Adds a TMDB result to the end of a list: race-safe get-or-create of the shared
 * title row (never duplicated), then the list RPC. Returns the canonical row.
 */
export async function addCandidateToList(
  candidate: TitleCandidate,
  userId: string,
  scope: WatchScope,
): Promise<TitleRow> {
  const { data: title, error: rpcError } = await getOrCreateTitle(candidate)
  if (rpcError) throw rpcError
  if (!title) throw new Error('TMDB no devolvió un título válido.')
  await addTitleToList(userId, title.id, scope)
  return title
}

/**
 * Puts a title at the end of Hogar (every member takes part) or Para mí. Already
 * in that list: nothing changes. Finished there before: a new viewing starts and
 * the history (completion date, rating, review) is kept.
 */
export async function addTitleToList(
  userId: string,
  titleId: string,
  scope: WatchScope,
) {
  const { error } = await supabase.rpc('add_title_to_list', {
    p_title_id: titleId,
    p_scope: scope,
  })
  if (!error) return
  if (!isMissingFunctionError(error, 'add_title_to_list')) throw error
  // Database behind the migrations: the old single-row write.
  await legacyUpsertState(userId, titleId, {
    watch_status: 'watchlist',
    ...(scope === 'personal' ? { watch_scope: scope } : {}),
  })
}

export interface StatusOptions {
  /** Date it was finished (watched only). Defaults to now. */
  completedOn?: string | null
  /** Undo: forget the last completion instead of keeping it as history. */
  clearCompletion?: boolean
}

/**
 * Sets the viewer's own status in one list. Never touches the partner: in Hogar
 * the title stays until every member finished it.
 */
export async function setListStatus(
  userId: string,
  titleId: string,
  scope: WatchScope,
  status: WatchStatus,
  options: StatusOptions = {},
) {
  const { error } = await supabase.rpc('set_title_status', {
    p_title_id: titleId,
    p_scope: scope,
    p_status: status,
    ...(options.completedOn ? { p_completed_on: options.completedOn } : {}),
    ...(options.clearCompletion ? { p_clear_completion: true } : {}),
  })
  if (!error) return
  if (!isMissingFunctionError(error, 'set_title_status')) throw error
  await legacyUpsertState(userId, titleId, { watch_status: status })
}

/**
 * Takes a title out of a list without finishing it. Para mí: the viewer's
 * participation goes. Hogar: it goes for both, unless the partner already
 * started it (the server refuses rather than wiping their progress).
 */
export async function removeTitleFromList(
  userId: string,
  titleId: string,
  scope: WatchScope,
) {
  const { error } = await supabase.rpc('remove_title_from_list', {
    p_title_id: titleId,
    p_scope: scope,
  })
  if (!error) return
  if (!isMissingFunctionError(error, 'remove_title_from_list')) throw error
  await legacyUpsertState(userId, titleId, { watch_status: null })
}

async function legacyUpsertState(
  userId: string,
  titleId: string,
  patch: { watch_status?: WatchStatus | null; watch_scope?: WatchScope },
) {
  const { error } = await supabase
    .from('user_title_state')
    .upsert(
      { user_id: userId, title_id: titleId, ...patch },
      { onConflict: 'user_id,title_id' },
    )
  if (error) throw error
}

export async function setRating(
  userId: string,
  titleId: string,
  rating: number | null,
) {
  const { error } = await supabase
    .from('user_title_state')
    .upsert(
      { user_id: userId, title_id: titleId, rating },
      { onConflict: 'user_id,title_id' },
    )
  if (error) throw error
}

export async function setFavorite(
  userId: string,
  titleId: string,
  isFavorite: boolean,
) {
  const { error } = await supabase
    .from('user_title_state')
    .upsert(
      { user_id: userId, title_id: titleId, is_favorite: isFavorite },
      { onConflict: 'user_id,title_id' },
    )
  if (error) throw error
}

/**
 * Removes the caller's own state (and review) for a title. The shared title
 * row is deleted by the RPC only when it becomes orphaned (nobody in the
 * household references it anymore). Returns true when the title itself was
 * removed, false when the partner still holds it in the shared catalog.
 */
export async function removeTitleFromCatalog(
  titleId: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc('remove_title_from_catalog', {
    p_title_id: titleId,
  })
  if (error) throw error
  return data ?? false
}

/**
 * Atomically rewrites the shared household watchlist order. `orderedTitleIds`
 * must be exactly the titles the household currently has pending as 'shared'
 * (both members see the same list), in the new order 1..N.
 */
export async function reorderWatchlist(orderedTitleIds: string[]) {
  const { error } = await supabase.rpc('reorder_household_watchlist', {
    p_ordered_title_ids: orderedTitleIds,
  })
  if (error) throw error
}

/**
 * Atomically rewrites the caller's personal watchlist order.
 * `orderedTitleIds` must be exactly the caller's own pending 'personal' titles,
 * in the new order 1..N. Nobody else, not even a household partner, can read or
 * reorder this list.
 */
export async function reorderPersonalWatchlist(orderedTitleIds: string[]) {
  const { error } = await supabase.rpc('reorder_personal_watchlist', {
    p_ordered_title_ids: orderedTitleIds,
  })
  if (error) throw error
}
