import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CalendarIcon,
  CheckCheckIcon,
  CheckIcon,
  ClockIcon,
  PlayIcon,
  TvIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { RatingPicker, RatingStars } from '@/components/catalog'
import { ProgressBar } from '@/components/series-progress'
import { useAuth } from '@/lib/auth'
import type { CatalogItem } from '@/lib/catalog'
import { isMissingTableError } from '@/lib/db-errors'
import {
  episodeLabel,
  isEpisodeAired,
  ownProgress,
  progressText,
  seriesProgress,
  todayIso,
  withEpisodes,
} from '@/lib/episode-progress'
import type { EpisodeInput } from '@/lib/episode-progress'
import { describeListError } from '@/lib/list-messages'
import {
  queryKeys,
  useCatalogMutations,
  useEpisodeProgress,
  useEpisodeProgressMutation,
  useEpisodeRatingMutations,
  useEpisodeRatings,
  useHouseholdContext,
} from '@/lib/queries'
import { fetchSeasonEpisodes } from '@/lib/tmdb/details'
import type {
  EpisodeSummary,
  SeasonEpisodes,
  SeriesSummary,
} from '@/lib/tmdb/details'
import { stillUrl } from '@/lib/tmdb/config'
import { tmdbUserMessage } from '@/lib/tmdb/errors'
import type { EpisodeRatingRow } from '@/lib/episodes'
import { formatShortDate } from '@/lib/format'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { WATCHLIST_SCOPES, watchlistScopeLabel } from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'

function seasonLabel(seasonNumber: number): string {
  return seasonNumber === 0 ? 'Especiales' : `Temporada ${seasonNumber}`
}

function seasonChipLabel(seasonNumber: number): string {
  return seasonNumber === 0 ? 'Especiales' : `T${seasonNumber}`
}

/** Indexes one member's ratings by TMDB episode id. */
function ratingsByEpisode(
  rows: EpisodeRatingRow[],
  userId: string | undefined,
): Map<number, EpisodeRatingRow> {
  const map = new Map<number, EpisodeRatingRow>()
  for (const row of rows) {
    if (row.user_id === userId && !map.has(row.tmdb_episode_id)) {
      map.set(row.tmdb_episode_id, row)
    }
  }
  return map
}

function toInput(episode: EpisodeSummary): EpisodeInput {
  return {
    id: episode.id,
    season: episode.seasonNumber,
    episode: episode.episodeNumber,
  }
}

/**
 * Lists the viewer tracks this series in: the ones where they have their own
 * participation. Unfinished ones first, so the progress shown by default is the
 * one in use.
 */
function trackedScopes(item: CatalogItem): WatchlistScope[] {
  const scopes = WATCHLIST_SCOPES.filter((scope) =>
    scope === 'shared' ? item.ownShared : item.ownPersonal,
  )
  return [...scopes].sort((a, b) => {
    const done = (scope: WatchlistScope) =>
      (scope === 'shared' ? item.ownShared : item.ownPersonal)?.status ===
      'watched'
        ? 1
        : 0
    return done(a) - done(b)
  })
}

/**
 * Episodes of a series with the viewer's own progress: mark episodes, a whole
 * season or the whole series, see the percentage and continue with the next
 * one. In Hogar the partner's progress shows discreetly. Seasons come from the
 * title details; episodes are fetched per season on demand. Each episode also
 * keeps its rating picker.
 */
export function EpisodesSection({
  item,
  series,
}: {
  item: CatalogItem
  series: SeriesSummary
}) {
  const titleId = item.title.id
  const tmdbId = item.title.tmdb_id
  const seasons = series.seasons
  const auth = useAuth()
  const queryClient = useQueryClient()
  const { secondMember: partner } = useHouseholdContext(auth.user)
  const ratingsQuery = useEpisodeRatings(titleId)
  const ratingMutations = useEpisodeRatingMutations(auth.user)
  const progressQuery = useEpisodeProgress(auth.user)
  const mark = useEpisodeProgressMutation(auth.user)
  const catalogMutations = useCatalogMutations(auth.user)

  const scopes = trackedScopes(item)
  const [chosenScope, setChosenScope] = useState<WatchlistScope | null>(null)
  const scope =
    chosenScope && scopes.includes(chosenScope) ? chosenScope : scopes[0]

  const today = todayIso()
  const titleProgress = progressQuery.data?.get(titleId)
  const watched = scope ? ownProgress(titleProgress, scope) : null
  const progress = seriesProgress(series, watched, today)
  const partnerProgress =
    scope === 'shared' && partner && titleProgress?.partnerShared
      ? seriesProgress(series, titleProgress.partnerShared, today)
      : null
  const status = scope
    ? (scope === 'shared' ? item.ownShared : item.ownPersonal)?.status
    : undefined

  const [selectedSeason, setSelectedSeason] = useState<number | null>(null)
  const defaultSeason =
    seasons.find((s) => s.seasonNumber === progress.next?.seasonNumber) ??
    seasons.find((s) => s.seasonNumber === 1) ??
    seasons.find((s) => s.seasonNumber > 0) ??
    seasons[0]
  const activeSeason = selectedSeason ?? defaultSeason?.seasonNumber ?? null

  const episodesQuery = useQuery({
    queryKey: queryKeys.seasonEpisodes(tmdbId, activeSeason ?? 0),
    queryFn: () => fetchSeasonEpisodes(tmdbId, activeSeason!),
    enabled: activeSeason != null,
    staleTime: 10 * 60 * 1000,
  })

  if (seasons.length === 0) return null

  const ratings = ratingsQuery.data ?? []
  const ownRatings = ratingsByEpisode(ratings, auth.user?.id)
  const partnerRatings = ratingsByEpisode(ratings, partner?.id)
  const ratingsUnavailable =
    ratingsQuery.isError &&
    isMissingTableError(ratingsQuery.error, 'episode_ratings')
  const busy = mark.isPending

  const seasonEpisodes = (number: number) =>
    queryClient.fetchQuery<SeasonEpisodes>({
      queryKey: queryKeys.seasonEpisodes(tmdbId, number),
      queryFn: () => fetchSeasonEpisodes(tmdbId, number),
      staleTime: 10 * 60 * 1000,
    })

  function offerToFinish(after: ReturnType<typeof seriesProgress>) {
    if (!scope || !after.complete || after.upToDate || status === 'watched') {
      return
    }
    toast({
      title: 'Has visto todos los episodios',
      description: item.title.title,
      duration: 8000,
      action: {
        label: 'Marcar como vista',
        onClick: () =>
          catalogMutations.setStatus.mutate({
            titleId,
            scope,
            status: 'watched',
          }),
      },
    })
  }

  function setWatched(
    episodes: EpisodeInput[],
    add: boolean,
    options: { finish?: boolean; success?: string } = {},
  ) {
    if (!scope || episodes.length === 0) return
    const after = seriesProgress(
      series,
      withEpisodes(watched, episodes, add),
      today,
    )
    mark.mutate(
      { titleId, scope, episodes, watched: add, finish: options.finish },
      {
        onSuccess: () => {
          if (options.success) {
            toast({ title: options.success, description: item.title.title })
          }
          if (add && !options.finish) offerToFinish(after)
        },
        onError: (error) =>
          toast({
            title: 'No se pudo guardar el progreso',
            description: describeListError(error, item.title.title),
            variant: 'destructive',
          }),
      },
    )
  }

  async function continueWatching() {
    const next = progress.next
    if (!next) return
    try {
      const season = await seasonEpisodes(next.seasonNumber)
      const episode = season.episodes.find(
        (entry) => entry.episodeNumber === next.episodeNumber,
      )
      if (episode) {
        setWatched([toInput(episode)], true, {
          success: `${episodeLabel(next)} visto`,
        })
      }
    } catch (error) {
      toast({
        title: 'No se pudo cargar el episodio',
        description: tmdbUserMessage(error),
        variant: 'destructive',
      })
    }
  }

  async function markWholeSeries() {
    try {
      const regular = seasons.filter((s) => s.seasonNumber >= 1)
      const all = await Promise.all(
        regular.map((s) => seasonEpisodes(s.seasonNumber)),
      )
      const aired = all
        .flatMap((s) => s.episodes)
        .filter((episode) => isEpisodeAired(episode, series.lastAired, today))
        .map(toInput)
      // A series that is still airing stays «Viendo · al día»; an ended one is
      // finished in the same transaction.
      const ended = !series.inProduction && series.nextToAir == null
      setWatched(aired, true, {
        finish: ended,
        success: ended ? 'Serie marcada como vista' : 'Al día con la serie',
      })
    } catch (error) {
      toast({
        title: 'No se pudieron cargar los episodios',
        description: tmdbUserMessage(error),
        variant: 'destructive',
      })
    }
  }

  const seasonData = episodesQuery.data
  const airedInSeason =
    seasonData?.episodes.filter((episode) =>
      isEpisodeAired(episode, series.lastAired, today),
    ) ?? []
  const seenInSeason = watched?.get(activeSeason ?? -1)
  const seasonComplete =
    airedInSeason.length > 0 &&
    airedInSeason.every((episode) => seenInSeason?.has(episode.episodeNumber))

  return (
    <section className="flex flex-col gap-3" aria-labelledby="episodes-title">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="episodes-title" className="text-base font-semibold">
            Episodios
          </h2>
          {scopes.length > 1 ? (
            <div
              className="flex gap-1"
              role="group"
              aria-label="Progreso de la lista"
            >
              {scopes.map((option) => (
                <Button
                  key={option}
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-pressed={option === scope}
                  className={
                    option === scope
                      ? 'bg-secondary text-secondary-foreground'
                      : 'text-muted-foreground'
                  }
                  onClick={() => setChosenScope(option)}
                >
                  {watchlistScopeLabel(option)}
                </Button>
              ))}
            </div>
          ) : null}
        </div>

        {scope ? (
          <Card className="flex flex-col gap-2 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">{progressText(progress)}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {progress.percent}%
              </span>
            </div>
            <ProgressBar
              percent={progress.percent}
              label={`Tu progreso en ${watchlistScopeLabel(scope)}: ${progress.percent}%`}
            />
            {partnerProgress ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="shrink-0">{partner?.display_name}</span>
                <ProgressBar
                  tone="muted"
                  className="max-w-32"
                  percent={partnerProgress.percent}
                  label={`Progreso de ${partner?.display_name}: ${partnerProgress.percent}%`}
                />
                <span className="truncate">
                  {progressText(partnerProgress)}
                </span>
              </div>
            ) : null}
            {progress.upToDate && series.nextToAir?.airDate ? (
              <p className="text-xs text-muted-foreground">
                Próximo episodio el {formatShortDate(series.nextToAir.airDate)}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {progress.next ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => void continueWatching()}
                >
                  <PlayIcon />
                  {progress.watched > 0 ? 'Continuar' : 'Empezar'}:{' '}
                  {episodeLabel(progress.next)} visto
                </Button>
              ) : null}
              {!progress.complete && progress.total > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void markWholeSeries()}
                >
                  <CheckCheckIcon />
                  Marcar toda la serie
                </Button>
              ) : null}
            </div>
          </Card>
        ) : (
          <p className="text-xs text-muted-foreground">
            Añádela a Hogar o a Para mí para llevar la cuenta de los episodios
            que has visto.
          </p>
        )}
      </header>

      <div
        className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1"
        role="group"
        aria-label="Temporadas"
      >
        {seasons.map((season) => {
          const active = season.seasonNumber === activeSeason
          const seen = watched?.get(season.seasonNumber)?.size ?? 0
          return (
            <Button
              key={season.id}
              type="button"
              size="sm"
              variant={active ? 'default' : 'outline'}
              aria-pressed={active}
              className="shrink-0"
              onClick={() => setSelectedSeason(season.seasonNumber)}
            >
              <TvIcon />
              {seasonChipLabel(season.seasonNumber)}
              {scope && season.episodeCount > 0 ? (
                <span
                  className={cn(
                    'text-xs tabular-nums',
                    active ? 'opacity-80' : 'text-muted-foreground',
                  )}
                >
                  {seen}/{season.episodeCount}
                </span>
              ) : null}
            </Button>
          )
        })}
      </div>

      {ratingsUnavailable ? (
        <Card className="bg-muted/40 p-3 text-xs text-muted-foreground">
          Las calificaciones por episodio todavía no están disponibles en este
          entorno. Si administras la base de datos, aplica las migraciones
          pendientes.
        </Card>
      ) : ratingsQuery.isError ? (
        <Card className="flex flex-col items-start gap-2 bg-destructive/10 p-3">
          <p role="alert" className="text-sm text-destructive">
            No se pudieron cargar las calificaciones de los episodios.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void ratingsQuery.refetch()}
          >
            Reintentar
          </Button>
        </Card>
      ) : null}

      {progressQuery.isError ? (
        <Card className="flex flex-col items-start gap-2 bg-destructive/10 p-3">
          <p role="alert" className="text-sm text-destructive">
            No se pudo cargar tu progreso de episodios.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void progressQuery.refetch()}
          >
            Reintentar
          </Button>
        </Card>
      ) : null}

      {episodesQuery.isLoading ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-24 w-full rounded-lg" />
          ))}
        </div>
      ) : null}

      {episodesQuery.isError ? (
        <Card className="flex flex-col items-start gap-2 bg-destructive/10 p-3">
          <p role="alert" className="text-sm text-destructive">
            {tmdbUserMessage(episodesQuery.error)}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void episodesQuery.refetch()}
          >
            Reintentar
          </Button>
        </Card>
      ) : null}

      {seasonData && seasonData.episodes.length > 0 ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">
              {seasonLabel(seasonData.seasonNumber)}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {seasonData.episodes.length}{' '}
                {seasonData.episodes.length === 1 ? 'episodio' : 'episodios'}
                {seasonData.seasonNumber === 0 ? ' · no cuentan en el %' : ''}
              </span>
            </p>
            {scope && airedInSeason.length > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  setWatched(airedInSeason.map(toInput), !seasonComplete, {
                    success: seasonComplete
                      ? `${seasonLabel(seasonData.seasonNumber)} desmarcada`
                      : `${seasonLabel(seasonData.seasonNumber)} vista`,
                  })
                }
              >
                <CheckCheckIcon />
                {seasonComplete ? 'Desmarcar temporada' : 'Marcar temporada'}
              </Button>
            ) : null}
          </div>
          <ol className="flex flex-col gap-2">
            {seasonData.episodes.map((episode) => {
              const own = ownRatings.get(episode.id)?.rating ?? null
              const partnerRating =
                partnerRatings.get(episode.id)?.rating ?? null
              const still = stillUrl(episode.stillPath, 300)
              const aired = isEpisodeAired(episode, series.lastAired, today)
              const seen = Boolean(seenInSeason?.has(episode.episodeNumber))
              const isNext =
                progress.next?.seasonNumber === episode.seasonNumber &&
                progress.next?.episodeNumber === episode.episodeNumber
              return (
                <li
                  key={episode.id}
                  className={cn(
                    'flex gap-3 rounded-lg border border-border bg-card p-2.5',
                    isNext && 'ring-1 ring-watching/50',
                    !aired && 'opacity-70',
                  )}
                >
                  {scope ? (
                    <button
                      type="button"
                      disabled={busy || !aired}
                      aria-pressed={seen}
                      aria-label={
                        seen
                          ? `Desmarcar ${episodeLabel({ seasonNumber: episode.seasonNumber, episodeNumber: episode.episodeNumber })}`
                          : `Marcar ${episodeLabel({ seasonNumber: episode.seasonNumber, episodeNumber: episode.episodeNumber })} como visto`
                      }
                      onClick={() => setWatched([toInput(episode)], !seen)}
                      className={cn(
                        'flex size-8 shrink-0 items-center justify-center self-start rounded-full border transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed',
                        seen
                          ? 'border-watched bg-watched text-background'
                          : 'border-border text-muted-foreground hover:border-watched hover:text-watched',
                      )}
                    >
                      <CheckIcon className="size-4" />
                    </button>
                  ) : null}

                  <div className="hidden w-28 shrink-0 self-start overflow-hidden rounded-md bg-muted sm:block">
                    {still ? (
                      <img
                        src={still}
                        alt=""
                        loading="lazy"
                        className="aspect-video w-full object-cover"
                      />
                    ) : (
                      <div className="flex aspect-video items-center justify-center text-xs text-muted-foreground">
                        {episode.episodeNumber}
                      </div>
                    )}
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-baseline gap-2">
                      <span className="shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
                        {episode.seasonNumber}×{episode.episodeNumber}
                      </span>
                      <p className="min-w-0 truncate text-sm font-medium">
                        {episode.name}
                      </p>
                      {isNext ? (
                        <span className="shrink-0 text-xs text-watching">
                          Siguiente
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {episode.airDate ? (
                        <span className="inline-flex items-center gap-1">
                          <CalendarIcon className="size-3" />
                          {aired
                            ? formatShortDate(episode.airDate)
                            : `Se estrena el ${formatShortDate(episode.airDate)}`}
                        </span>
                      ) : !aired ? (
                        <span>Sin fecha de estreno</span>
                      ) : null}
                      {episode.runtimeMinutes ? (
                        <span className="inline-flex items-center gap-1">
                          <ClockIcon className="size-3" />
                          {episode.runtimeMinutes} min
                        </span>
                      ) : null}
                    </div>

                    {episode.overview ? (
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        {episode.overview}
                      </p>
                    ) : null}

                    {aired ? (
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                        {ratingsUnavailable ? null : (
                          <RatingPicker
                            compact
                            rating={own}
                            disabled={ratingMutations.isPending}
                            onChange={(rating) => {
                              if (rating == null) {
                                ratingMutations.clear.mutate({
                                  titleId,
                                  tmdbEpisodeId: episode.id,
                                })
                                return
                              }
                              ratingMutations.rate.mutate({
                                titleId,
                                episode: {
                                  tmdbEpisodeId: episode.id,
                                  seasonNumber: episode.seasonNumber,
                                  episodeNumber: episode.episodeNumber,
                                },
                                rating,
                              })
                            }}
                          />
                        )}
                        {partnerRating != null ? (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <span className="font-medium">
                              {partner?.display_name}
                            </span>
                            <RatingStars rating={partnerRating} />
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ol>
          {ratingMutations.rate.isError || ratingMutations.clear.isError ? (
            <p role="alert" className="text-xs text-destructive">
              No se pudo guardar la calificación del episodio.
            </p>
          ) : null}
        </>
      ) : null}

      {seasonData && seasonData.episodes.length === 0 ? (
        <Card className="bg-muted/40 p-3 text-sm text-muted-foreground">
          TMDB no tiene episodios para {seasonLabel(activeSeason ?? 0)}.
        </Card>
      ) : null}
    </section>
  )
}
