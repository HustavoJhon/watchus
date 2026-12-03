import { supabase } from '@/lib/supabase'
import type { WatchScope } from '@/lib/catalog'
import { isMissingFunctionError, isMissingTableError } from '@/lib/db-errors'
import type {
  EpisodePointer,
  SeasonSummary,
  SeriesSummary,
} from '@/lib/tmdb/details'

/** Watched episode numbers of one participation, by season. */
export type WatchedBySeason = Map<number, Set<number>>

/** The progress a viewer can see for one title. */
export interface TitleProgress {
  ownShared: WatchedBySeason | null
  ownPersonal: WatchedBySeason | null
  /** The partner's Hogar progress. Their Para mí never reaches the client. */
  partnerShared: WatchedBySeason | null
  /** Last time the viewer marked an episode, in any list. */
  lastWatchedAt: string | null
}

export interface ProgressSeasonRow {
  user_id: string | null
  title_id: string | null
  scope: WatchScope | null
  season_number: number | null
  episodes: number[] | null
  last_watched_at: string | null
}

const PAGE = 1000

/**
 * Every progress row the viewer can read (their own, and their partner's in
 * Hogar), one row per member, list and season. Paged, so a large catalog is
 * never cut at PostgREST's row limit. A database without the migration reads
 * as «no progress yet».
 */
export async function getProgressSeasons(): Promise<ProgressSeasonRow[]> {
  const rows: ProgressSeasonRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('episode_progress_seasons')
      .select(
        'user_id, title_id, scope, season_number, episodes, last_watched_at',
      )
      .order('title_id')
      .order('user_id')
      .order('scope')
      .order('season_number')
      .range(from, from + PAGE - 1)
    if (error) {
      if (isMissingTableError(error, 'episode_progress_seasons')) return []
      throw error
    }
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
  }
}

/** Groups the rows by title, person and list. */
export function indexProgress(
  rows: ProgressSeasonRow[],
  userId: string,
): Map<string, TitleProgress> {
  const index = new Map<string, TitleProgress>()
  for (const row of rows) {
    if (!row.title_id || !row.user_id || !row.scope) continue
    if (row.season_number == null) continue
    const own = row.user_id === userId
    // The partner's Para mí is private: RLS never sends it, and it is ignored
    // here even if it did arrive.
    if (!own && row.scope !== 'shared') continue

    const entry = index.get(row.title_id) ?? {
      ownShared: null,
      ownPersonal: null,
      partnerShared: null,
      lastWatchedAt: null,
    }
    const key = own
      ? row.scope === 'shared'
        ? 'ownShared'
        : 'ownPersonal'
      : 'partnerShared'
    const seasons = entry[key] ?? new Map<number, Set<number>>()
    seasons.set(row.season_number, new Set(row.episodes ?? []))
    entry[key] = seasons
    if (
      own &&
      row.last_watched_at &&
      (!entry.lastWatchedAt || row.last_watched_at > entry.lastWatchedAt)
    ) {
      entry.lastWatchedAt = row.last_watched_at
    }
    index.set(row.title_id, entry)
  }
  return index
}

/** The viewer's progress in one list. */
export function ownProgress(
  progress: TitleProgress | undefined,
  scope: WatchScope,
): WatchedBySeason | null {
  if (!progress) return null
  return scope === 'shared' ? progress.ownShared : progress.ownPersonal
}

export interface EpisodeRef {
  seasonNumber: number
  episodeNumber: number
}

export interface SeriesProgress {
  /** Aired regular episodes watched (specials never count). */
  watched: number
  /** Aired regular episodes. */
  total: number
  /** 0..100, rounded down so 100 only means «everything aired». */
  percent: number
  /** Where to continue: after the furthest watched, else the first gap. */
  next: EpisodeRef | null
  /** Every aired episode watched. */
  complete: boolean
  /** Complete, but the series is still airing: «al día». */
  upToDate: boolean
}

/**
 * Episodes of a season that have aired. Specials (season 0) never count.
 * With TMDB's last aired episode the count is exact: later seasons have none,
 * its own season stops at that episode. Without it, a season counts once its
 * air date has passed.
 */
export function airedCount(
  season: SeasonSummary,
  lastAired: EpisodePointer | null,
  today: string,
): number {
  if (season.seasonNumber < 1) return 0
  if (lastAired) {
    if (season.seasonNumber > lastAired.seasonNumber) return 0
    if (season.seasonNumber === lastAired.seasonNumber) {
      return Math.min(season.episodeCount, lastAired.episodeNumber)
    }
    return season.episodeCount
  }
  if (!season.airDate || season.airDate > today) return 0
  return season.episodeCount
}

export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10)
}

/**
 * Progress of a series for one participation: how many aired episodes are
 * watched, the percentage, and where to continue.
 */
export function seriesProgress(
  summary: Pick<
    SeriesSummary,
    'seasons' | 'lastAired' | 'nextToAir' | 'inProduction'
  >,
  watched: WatchedBySeason | null,
  today: string = todayIso(),
): SeriesProgress {
  const seasons = summary.seasons
    .filter((season) => season.seasonNumber >= 1)
    .map((season) => ({
      number: season.seasonNumber,
      aired: airedCount(season, summary.lastAired, today),
    }))
    .sort((a, b) => a.number - b.number)

  let total = 0
  let count = 0
  let furthest: EpisodeRef | null = null
  let firstGap: EpisodeRef | null = null
  for (const season of seasons) {
    const seen = watched?.get(season.number)
    for (let episode = 1; episode <= season.aired; episode += 1) {
      total += 1
      if (seen?.has(episode)) {
        count += 1
        furthest = { seasonNumber: season.number, episodeNumber: episode }
      } else if (!firstGap) {
        firstGap = { seasonNumber: season.number, episodeNumber: episode }
      }
    }
  }

  const next = furthest
    ? (episodeAfter(seasons, furthest) ?? firstGap)
    : firstGap

  const complete = total > 0 && count === total
  return {
    watched: count,
    total,
    percent: total === 0 ? 0 : Math.floor((count / total) * 100),
    next,
    complete,
    upToDate: complete && (summary.inProduction || summary.nextToAir != null),
  }
}

function episodeAfter(
  seasons: Array<{ number: number; aired: number }>,
  from: EpisodeRef,
): EpisodeRef | null {
  for (const season of seasons) {
    if (season.number < from.seasonNumber) continue
    const start =
      season.number === from.seasonNumber ? from.episodeNumber + 1 : 1
    if (start <= season.aired) {
      return { seasonNumber: season.number, episodeNumber: start }
    }
  }
  return null
}

/** «T2 · E5» */
export function episodeLabel(ref: EpisodeRef): string {
  return `T${ref.seasonNumber} · E${ref.episodeNumber}`
}

/** One episode as the RPC receives it. */
export interface EpisodeInput {
  id: number
  season: number
  episode: number
}

/**
 * Marks (or unmarks) the viewer's own episodes in one list. `finish` also marks
 * the title as watched in the same transaction.
 */
export async function setEpisodesWatched(
  titleId: string,
  scope: WatchScope,
  episodes: EpisodeInput[],
  watched: boolean,
  finish = false,
) {
  const { error } = await supabase.rpc('set_episodes_watched', {
    p_title_id: titleId,
    p_scope: scope,
    p_episodes: episodes.map(({ id, season, episode }) => ({
      id,
      season,
      episode,
    })),
    p_watched: watched,
    ...(finish ? { p_finish: true } : {}),
  })
  if (error) {
    if (isMissingFunctionError(error, 'set_episodes_watched')) {
      throw new Error(
        'El seguimiento de episodios todavía no está disponible en este entorno.',
      )
    }
    throw error
  }
}

/**
 * Optimistic copy of the server rule for the viewer's own rows: the given
 * episodes are added to (or removed from) the viewer's progress in that list.
 */
export function applyEpisodeChange(
  rows: ProgressSeasonRow[],
  userId: string,
  titleId: string,
  scope: WatchScope,
  episodes: EpisodeInput[],
  watched: boolean,
  now: string = new Date().toISOString(),
): ProgressSeasonRow[] {
  const bySeason = new Map<number, number[]>()
  for (const { season, episode } of episodes) {
    bySeason.set(season, [...(bySeason.get(season) ?? []), episode])
  }
  const mine = (row: ProgressSeasonRow) =>
    row.user_id === userId && row.title_id === titleId && row.scope === scope

  const next = rows.map((row) => {
    if (!mine(row) || row.season_number == null) return row
    const changed = bySeason.get(row.season_number)
    if (!changed) return row
    bySeason.delete(row.season_number)
    const set = new Set(row.episodes ?? [])
    for (const episode of changed) {
      if (watched) set.add(episode)
      else set.delete(episode)
    }
    return {
      ...row,
      episodes: [...set].sort((a, b) => a - b),
      last_watched_at: watched ? now : row.last_watched_at,
    }
  })
  if (watched) {
    for (const [season, list] of bySeason) {
      next.push({
        user_id: userId,
        title_id: titleId,
        scope,
        season_number: season,
        episodes: [...new Set(list)].sort((a, b) => a - b),
        last_watched_at: now,
      })
    }
  }
  return next.filter((row) => !mine(row) || (row.episodes?.length ?? 0) > 0)
}

/**
 * Whether an episode has aired, so it can be marked. Regular episodes follow
 * TMDB's last aired episode when known; specials and series without that
 * pointer follow the episode's own air date.
 */
export function isEpisodeAired(
  episode: {
    seasonNumber: number
    episodeNumber: number
    airDate: string | null
  },
  lastAired: EpisodePointer | null,
  today: string = todayIso(),
): boolean {
  if (lastAired && episode.seasonNumber >= 1) {
    return (
      episode.seasonNumber < lastAired.seasonNumber ||
      (episode.seasonNumber === lastAired.seasonNumber &&
        episode.episodeNumber <= lastAired.episodeNumber)
    )
  }
  return episode.airDate != null && episode.airDate <= today
}

/** A copy of `watched` with some episodes added or removed. */
export function withEpisodes(
  watched: WatchedBySeason | null,
  episodes: EpisodeInput[],
  add: boolean,
): WatchedBySeason {
  const next: WatchedBySeason = new Map(
    [...(watched ?? new Map<number, Set<number>>())].map(([season, set]) => [
      season,
      new Set(set),
    ]),
  )
  for (const { season, episode } of episodes) {
    const set = next.get(season) ?? new Set<number>()
    if (add) set.add(episode)
    else set.delete(episode)
    next.set(season, set)
  }
  return next
}

/** «12 de 30 · sigue T2 · E3», «Al día · 30 episodios», «Completa · …». */
export function progressText(progress: SeriesProgress): string {
  if (progress.total === 0) return 'Aún sin episodios emitidos'
  if (progress.upToDate) return `Al día · ${progress.total} episodios`
  if (progress.complete) return `Completa · ${progress.total} episodios`
  const base = `${progress.watched} de ${progress.total}`
  return progress.next ? `${base} · sigue ${episodeLabel(progress.next)}` : base
}
