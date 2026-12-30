import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { BotIcon, InfoIcon, ListPlusIcon, RefreshCwIcon } from 'lucide-react'
import { CandidateLink, TmdbScore } from '@/components/candidate-card'
import { mediaTypeLabel } from '@/components/catalog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth'
import type { CatalogItem } from '@/lib/catalog'
import {
  useAddCandidate,
  useEpisodeProgress,
  useListScopes,
  useWatchTonight,
} from '@/lib/queries'
import { tmdbKeyOf } from '@/lib/recommendations'
import { posterUrl } from '@/lib/tmdb/config'
import { tmdbUserMessage } from '@/lib/tmdb/errors'
import type { TitleCandidate } from '@/lib/tmdb/mapper'
import {
  rankPending,
  recentlyWatched,
  rotateDaily,
  tonightMessage,
  tonightReason,
} from '@/lib/watch'
import type { TonightMode } from '@/lib/watch'
import { watchlistScopeLabel } from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'

/**
 * «¿Qué vemos hoy?»: an assistant that suggests one title at a time and says
 * why. The quick replies change where it looks (see `TonightMode`).
 */
export function WatchTonight({ items }: { items: CatalogItem[] }) {
  const auth = useAuth()
  const scopes = useListScopes(auth.user)
  const { add: addCandidate, isPending: adding } = useAddCandidate(auth.user)
  const progressQuery = useEpisodeProgress(auth.user)

  const [chosen, setChosen] = useState<TonightMode | null>(null)
  const [cursor, setCursor] = useState({ round: 0, index: 0 })

  const recent = useMemo(
    () => recentlyWatched(items, progressQuery.data),
    [items, progressQuery.data],
  )
  const pending = useMemo(
    () => rankPending(items, recent.items),
    [items, recent],
  )

  const knowsTaste = recent.items.length > 0
  const modes: Array<{ value: TonightMode; label: string }> = [
    ...(knowsTaste
      ? [
          {
            value: 'week' as const,
            label: recent.thisWeek
              ? 'Según esta semana'
              : 'Según lo último visto',
          },
        ]
      : []),
    ...(pending.length > 0
      ? [{ value: 'list' as const, label: 'Algo pendiente' }]
      : []),
    {
      value: 'different',
      label: knowsTaste ? 'Algo diferente' : 'Algo popular',
    },
  ]
  const mode =
    modes.find((option) => option.value === chosen)?.value ?? modes[0].value

  // Waits for the progress: it decides what «this week» was.
  const query = useWatchTonight(
    mode,
    recent.items,
    cursor.round,
    !progressQuery.isLoading,
  )
  const suggestions = useMemo(() => {
    const saved = new Set(
      items.map((item) => tmdbKeyOf(item.title.tmdb_id, item.title.media_type)),
    )
    return rotateDaily(query.data ?? []).filter(
      ({ candidate }) =>
        !saved.has(tmdbKeyOf(candidate.tmdbId, candidate.mediaType)),
    )
  }, [items, query.data])

  const pendingPick =
    mode === 'list' ? pending[cursor.index % pending.length] : undefined
  const newPick = mode === 'list' ? undefined : suggestions[cursor.index]
  const loading = mode !== 'list' && query.isPending

  function choose(next: TonightMode) {
    setChosen(next)
    setCursor({ round: 0, index: 0 })
  }

  function another() {
    // Pinned, so data arriving later does not switch the answer.
    setChosen(mode)
    setCursor(
      mode === 'list' || cursor.index + 1 < suggestions.length
        ? { ...cursor, index: cursor.index + 1 }
        : { round: cursor.round + 1, index: 0 },
    )
  }

  function add(candidate: TitleCandidate, scope: WatchlistScope) {
    setChosen(mode)
    addCandidate(candidate, scope)
  }

  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary"
        >
          <BotIcon className="size-5" />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-base font-semibold">¿Qué vemos hoy?</h2>
          <p
            aria-live="polite"
            className="rounded-lg rounded-tl-none bg-muted px-3 py-2 text-sm"
          >
            {tonightMessage(mode, recent)}
          </p>
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-44 w-full rounded-lg" />
      ) : pendingPick ? (
        <PickCard
          title={pendingPick.item.title.title}
          year={pendingPick.item.title.year}
          mediaType={pendingPick.item.title.media_type}
          genres={pendingPick.item.title.genres}
          overview={pendingPick.item.title.overview}
          posterPath={pendingPick.item.title.poster_path}
          reason={pendingPick.reason}
        >
          <Button asChild size="sm">
            <Link
              to="/app/title/$titleId"
              params={{ titleId: pendingPick.item.title.id }}
              search={{
                tmdbId: pendingPick.item.title.tmdb_id,
                mediaType: pendingPick.item.title.media_type,
              }}
            >
              Ver detalle
            </Link>
          </Button>
        </PickCard>
      ) : newPick ? (
        <PickCard {...newPick.candidate} reason={tonightReason(newPick.reason)}>
          {scopes.map((scope) => (
            <Button
              key={scope}
              type="button"
              size="sm"
              variant={scope === scopes[0] ? 'default' : 'secondary'}
              disabled={adding}
              onClick={() => add(newPick.candidate, scope)}
            >
              <ListPlusIcon />
              Añadir a {watchlistScopeLabel(scope)}
            </Button>
          ))}
          <Button asChild size="sm" variant="ghost">
            <CandidateLink candidate={newPick.candidate}>
              <InfoIcon />
              Ver información
            </CandidateLink>
          </Button>
        </PickCard>
      ) : query.isError ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm text-destructive">
            {tmdbUserMessage(query.error)}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
          >
            Reintentar
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No se me ocurre nada más por aquí. Prueba con otra opción.
        </p>
      )}

      <div
        role="group"
        aria-label="Qué tipo de sugerencia quieres"
        className="flex flex-wrap gap-2 border-t border-border pt-3"
      >
        {modes.map((option) => (
          <Button
            key={option.value}
            type="button"
            size="sm"
            variant={option.value === mode ? 'secondary' : 'ghost'}
            aria-pressed={option.value === mode}
            onClick={() => choose(option.value)}
          >
            {option.label}
          </Button>
        ))}
        {pendingPick ? (
          pending.length > 1 ? (
            <AnotherButton onClick={another} />
          ) : null
        ) : newPick ? (
          <AnotherButton onClick={another} />
        ) : null}
      </div>
    </Card>
  )
}

function AnotherButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="ml-auto"
      onClick={onClick}
    >
      <RefreshCwIcon />
      Otra
    </Button>
  )
}

function PickCard({
  title,
  year,
  mediaType,
  genres,
  overview,
  posterPath,
  voteAverage,
  reason,
  children,
}: Pick<
  TitleCandidate,
  'title' | 'year' | 'mediaType' | 'genres' | 'posterPath'
> & {
  overview: string | null
  voteAverage?: number | null
  reason: string
  children: ReactNode
}) {
  const poster = posterUrl(posterPath, 300)
  return (
    <div className="flex gap-4">
      <div className="aspect-[2/3] w-28 shrink-0 self-start overflow-hidden rounded-lg border border-border bg-muted">
        {poster ? (
          <img
            loading="lazy"
            decoding="async"
            src={poster}
            alt={`Póster de ${title}`}
            className="size-full object-cover"
          />
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p>
          <span className="text-lg font-bold">{title}</span>
          {year ? (
            <span className="ml-2 text-sm text-muted-foreground">{year}</span>
          ) : null}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">{mediaTypeLabel(mediaType)}</Badge>
          {genres.slice(0, 2).map((genre) => (
            <Badge key={genre} variant="outline">
              {genre}
            </Badge>
          ))}
          <span className="text-xs text-muted-foreground">
            <TmdbScore value={voteAverage} />
          </span>
        </div>
        <p className="text-sm font-medium">{reason}</p>
        {overview ? (
          <p className="line-clamp-3 text-sm text-muted-foreground">
            {overview}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">{children}</div>
      </div>
    </div>
  )
}
