import { useLayoutEffect, useRef, useState } from 'react'
import {
  HomeIcon,
  RefreshCwIcon,
  SparklesIcon,
  StarIcon,
  UserRoundIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth'
import type { CatalogItem } from '@/lib/catalog'
import { describeListError } from '@/lib/list-messages'
import { useCatalogMutations, useRecommendations } from '@/lib/queries'
import {
  explainReason,
  rankSeeds,
  recommendationsView,
  tmdbKeyOf,
  visibleSuggestions,
} from '@/lib/recommendations'
import type { RecommendationContext, Suggestion } from '@/lib/recommendations'
import { posterUrl } from '@/lib/tmdb/config'
import { tmdbUserMessage } from '@/lib/tmdb/errors'
import type { TmdbMediaType } from '@/lib/tmdb/types'
import { toast } from '@/lib/toast'
import { cn } from '@/lib/utils'
import { watchlistScopeLabel } from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'

const PAGE_SIZE = 12

const contexts: Array<{ value: RecommendationContext; label: string }> = [
  { value: 'shared', label: 'Para ustedes' },
  { value: 'personal', label: 'Para mí' },
]

const mediaTypes: Array<{ value: TmdbMediaType; label: string }> = [
  { value: 'movie', label: 'Películas' },
  { value: 'tv', label: 'Series' },
]

/**
 * Suggestions in Búsqueda, before typing anything. «Para ustedes» grows from
 * Hogar, «Para mí» from the viewer's own list; movies and series apart. Each
 * card says why it is there and adds straight to either list.
 */
export function Recommendations({
  items,
  initialMediaType,
}: {
  items: CatalogItem[]
  initialMediaType: TmdbMediaType
}) {
  const auth = useAuth()
  const mutations = useCatalogMutations(auth.user)
  const [context, setContext] = useState<RecommendationContext>('shared')
  const [mediaType, setMediaType] = useState<TmdbMediaType>(initialMediaType)
  const [firstRound, setFirstRound] = useState(0)
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set())
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  const seeds = rankSeeds(items, context, mediaType)
  const catalogKeys = new Set(
    items.map((item) => tmdbKeyOf(item.title.tmdb_id, item.title.media_type)),
  )
  const excluded = new Set([...catalogKeys, ...dismissed])

  // Read when a round is fetched, not part of the query key (see the hook).
  // Updated before the query's own effects run, so even the first round sees
  // the current seeds.
  const latest = useRef({ seeds, excluded })
  useLayoutEffect(() => {
    latest.current = { seeds, excluded }
  })

  const query = useRecommendations({
    user: auth.user,
    context,
    mediaType,
    firstRound,
    seeds: () => latest.current.seeds,
    excluded: () => latest.current.excluded,
    enabled: seeds.length > 0,
  })

  const suggestions = visibleSuggestions(
    query.data?.pages ?? [],
    excluded,
    mediaType,
  )
  const shown = suggestions.slice(0, visibleCount)
  const view = recommendationsView({
    seedCount: seeds.length,
    isLoading: query.isLoading || query.isFetchingNextPage,
    isError: query.isError,
    visibleCount: shown.length,
  })

  function reset() {
    setVisibleCount(PAGE_SIZE)
  }

  function refresh() {
    // What was on screen is not offered again in this session.
    setDismissed(
      new Set([
        ...dismissed,
        ...shown.map((s) => tmdbKeyOf(s.candidate.tmdbId, mediaType)),
      ]),
    )
    const lastRound = query.data?.pageParams.at(-1) ?? firstRound
    setFirstRound(Number(lastRound) + 1)
    reset()
  }

  function loadMore() {
    const next = visibleCount + PAGE_SIZE
    setVisibleCount(next)
    if (next >= suggestions.length && query.hasNextPage) {
      void query.fetchNextPage()
    }
  }

  function add(suggestion: Suggestion, scope: WatchlistScope) {
    const key = tmdbKeyOf(suggestion.candidate.tmdbId, mediaType)
    setBusyKey(key)
    mutations.add.mutate(
      { candidate: suggestion.candidate, scope },
      {
        onSuccess: () =>
          toast({
            title: `Añadido al final de ${watchlistScopeLabel(scope)}`,
            description: suggestion.candidate.title,
          }),
        onError: (error) =>
          toast({
            title: `No se pudo añadir a ${watchlistScopeLabel(scope)}`,
            description: describeListError(error, suggestion.candidate.title),
            variant: 'destructive',
          }),
        onSettled: () => setBusyKey(null),
      },
    )
  }

  const canLoadMore =
    view === 'ready' && (visibleCount < suggestions.length || query.hasNextPage)

  return (
    <section
      aria-labelledby="recommendations-title"
      className="flex flex-col gap-3"
    >
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="recommendations-title"
            className="flex items-center gap-1.5 text-base font-semibold"
          >
            <SparklesIcon className="size-4 text-favorite" />
            Recomendaciones
          </h2>
          {view === 'ready' || view === 'empty' ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={query.isFetching}
              onClick={refresh}
            >
              <RefreshCwIcon
                className={cn(query.isFetching && 'animate-spin')}
              />
              Otras sugerencias
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          <Segmented
            label="Para quién"
            options={contexts}
            value={context}
            onChange={(value) => {
              setContext(value)
              reset()
            }}
          />
          <Segmented
            label="Tipo de recomendación"
            options={mediaTypes}
            value={mediaType}
            onChange={(value) => {
              setMediaType(value)
              reset()
            }}
          />
        </div>
      </header>

      {view === 'no-seeds' ? (
        <Card className="flex flex-col items-center gap-1 bg-muted/40 p-6 text-center">
          <p className="text-sm font-medium">
            {context === 'shared'
              ? `Aún no hay ${mediaType === 'movie' ? 'películas' : 'series'} en Hogar`
              : `Aún no tienes ${mediaType === 'movie' ? 'películas' : 'series'} en Para mí`}
          </p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Busca arriba y añade algunas: las sugerencias salen de lo que{' '}
            {context === 'shared' ? 'tenéis' : 'tienes'} en la lista y de cómo
            lo puntuáis.
          </p>
        </Card>
      ) : null}

      {view === 'loading' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="aspect-[2/3] w-full rounded-lg" />
          ))}
        </div>
      ) : null}

      {view === 'error' ? (
        <Card className="flex flex-col items-start gap-2 bg-destructive/10 p-3">
          <p role="alert" className="text-sm text-destructive">
            {tmdbUserMessage(query.error)}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
          >
            Reintentar
          </Button>
        </Card>
      ) : null}

      {view === 'empty' ? (
        <Card className="bg-muted/40 p-6 text-center text-sm text-muted-foreground">
          No encontramos nada nuevo con estas pistas. Prueba «Otras sugerencias»
          o añade más títulos a la lista.
        </Card>
      ) : null}

      {view === 'ready' ? (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {shown.map((suggestion) => {
              const key = tmdbKeyOf(suggestion.candidate.tmdbId, mediaType)
              return (
                <li key={key} className="list-none">
                  <SuggestionCard
                    suggestion={suggestion}
                    reason={explainReason(suggestion.reason, context)}
                    busy={busyKey === key}
                    onAdd={(scope) => add(suggestion, scope)}
                  />
                </li>
              )
            })}
          </ul>
          {query.isError ? (
            <p role="alert" className="text-xs text-destructive">
              No se pudieron cargar más sugerencias.{' '}
              {tmdbUserMessage(query.error)}
            </p>
          ) : null}
          {canLoadMore ? (
            <Button
              type="button"
              variant="outline"
              className="self-center"
              disabled={query.isFetchingNextPage}
              onClick={loadMore}
            >
              {query.isFetchingNextPage ? 'Cargando…' : 'Ver más'}
            </Button>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Array<{ value: T; label: string }>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex gap-1" role="group" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <Button
            key={option.value}
            type="button"
            size="sm"
            variant={active ? 'secondary' : 'ghost'}
            aria-pressed={active}
            className={cn(!active && 'text-muted-foreground')}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </Button>
        )
      })}
    </div>
  )
}

function SuggestionCard({
  suggestion,
  reason,
  busy,
  onAdd,
}: {
  suggestion: Suggestion
  reason: string
  busy: boolean
  onAdd: (scope: WatchlistScope) => void
}) {
  const { candidate } = suggestion
  const poster = posterUrl(candidate.posterPath, 300)
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card">
      <div className="aspect-[2/3] overflow-hidden bg-muted">
        {poster ? (
          <img
            loading="lazy"
            decoding="async"
            src={poster}
            alt={`Póster de ${candidate.title}`}
            className="size-full object-cover"
          />
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3">
        <p className="line-clamp-2 text-sm leading-snug font-semibold">
          {candidate.title}
        </p>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{candidate.year ?? '—'}</span>
          {candidate.voteAverage != null ? (
            <span
              className="inline-flex items-center gap-0.5"
              aria-label={`Valoración en TMDB: ${candidate.voteAverage.toLocaleString('es-ES')} de 10`}
            >
              <StarIcon className="size-3 fill-rating text-rating" />
              {candidate.voteAverage.toLocaleString('es-ES', {
                minimumFractionDigits: 1,
              })}
            </span>
          ) : null}
        </div>
        <p className="mt-auto line-clamp-2 text-xs text-muted-foreground italic">
          {reason}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-1 border-t border-border p-2">
        <Button
          size="sm"
          variant="secondary"
          className="min-w-0 px-1.5"
          disabled={busy}
          aria-label={`Añadir ${candidate.title} a Hogar`}
          onClick={() => onAdd('shared')}
        >
          <HomeIcon />
          Hogar
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="min-w-0 px-1.5"
          disabled={busy}
          aria-label={`Añadir ${candidate.title} a Para mí`}
          onClick={() => onAdd('personal')}
        >
          <UserRoundIcon />
          Para mí
        </Button>
      </div>
    </article>
  )
}
