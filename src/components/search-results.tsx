import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  InfoIcon,
  ListPlusIcon,
  PlusIcon,
  StarIcon,
} from 'lucide-react'
import { TitleCard, mediaTypeLabel } from '@/components/catalog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth'
import type { CatalogItem } from '@/lib/catalog'
import { catalogSearch, filterCatalog, rankByQuery } from '@/lib/catalog-filter'
import { useCatalogMutations, useTitleSearch } from '@/lib/queries'
import { describeListError } from '@/lib/list-messages'
import { indexByTmdb, placementLabel, tmdbKey } from '@/lib/recent'
import { toast } from '@/lib/toast'
import { posterUrl } from '@/lib/tmdb/config'
import { tmdbUserMessage } from '@/lib/tmdb/errors'
import type { TitleCandidate } from '@/lib/tmdb/mapper'
import type { SearchMediaType } from '@/lib/tmdb/search'
import { queueSendOptions, watchlistScopeLabel } from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'
import { cn } from '@/lib/utils'

const LOCAL_LIMIT = 8

/**
 * Matches in the household catalog, computed in memory on every keystroke.
 * Shown first and visibly apart from TMDB, so «we already have it» is the
 * first thing you see.
 */
export function LocalSearchResults({
  items,
  query,
  mediaType,
}: {
  items: CatalogItem[]
  query: string
  mediaType: SearchMediaType
}) {
  const [showAll, setShowAll] = useState(false)
  const trimmed = query.trim()
  const matches = rankByQuery(
    filterCatalog(items, catalogSearch({ query: trimmed, type: mediaType })),
    trimmed,
  )
  if (!trimmed || matches.length === 0) return null

  return (
    <section aria-labelledby="local-results" className="flex flex-col gap-2">
      <header className="flex items-baseline justify-between gap-2">
        <h2 id="local-results" className="text-sm font-semibold">
          En vuestro catálogo
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {matches.length}
          </span>
        </h2>
        {matches.length > LOCAL_LIMIT ? (
          <button
            type="button"
            onClick={() => setShowAll((value) => !value)}
            className="text-xs font-medium text-primary"
          >
            {showAll ? 'Ver menos' : `Ver los ${matches.length}`}
          </button>
        ) : null}
      </header>
      <ul className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
        {(showAll ? matches : matches.slice(0, LOCAL_LIMIT)).map((item) => (
          <li key={item.title.id} className="w-28 shrink-0 list-none sm:w-32">
            <TitleCard item={item} meta={placementLabel(item)} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * TMDB results for the debounced query. Each result says whether the household
 * already has it; if so its action changes the list instead of adding again.
 */
export function TmdbSearchResults({
  items,
  query,
  typing,
  mediaType,
  page,
  onPageChange,
}: {
  items: CatalogItem[]
  query: string
  /** The user is still typing: results below belong to the previous query. */
  typing: boolean
  mediaType: SearchMediaType
  page: number
  onPageChange: (page: number) => void
}) {
  const auth = useAuth()
  const mutations = useCatalogMutations(auth.user)
  const search = useTitleSearch(query, { mediaType, page })
  const [busyKey, setBusyKey] = useState<string | null>(null)

  const catalogByTmdb = indexByTmdb(items)
  const results = search.data?.candidates ?? []
  const totalPages = search.data?.totalPages ?? 0
  const trimmed = query.trim()
  const stale = typing || search.isPlaceholderData

  function add(candidate: TitleCandidate, scope: WatchlistScope) {
    const key = tmdbKey(candidate.tmdbId, candidate.mediaType)
    setBusyKey(key)
    mutations.add.mutate(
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
        onSettled: () => setBusyKey(null),
      },
    )
  }

  function sendTo(item: CatalogItem, scope: WatchlistScope) {
    const key = tmdbKey(item.title.tmdb_id, item.title.media_type)
    setBusyKey(key)
    mutations.queue.mutate(
      { titleId: item.title.id, scope },
      {
        onSuccess: () =>
          toast({
            title: `Añadido al final de ${watchlistScopeLabel(scope)}`,
            description: item.title.title,
          }),
        onError: (error) =>
          toast({
            title: `No se pudo añadir a ${watchlistScopeLabel(scope)}`,
            description: describeListError(error, item.title.title),
            variant: 'destructive',
          }),
        onSettled: () => setBusyKey(null),
      },
    )
  }

  if (!trimmed) return null

  return (
    <section aria-labelledby="tmdb-results" className="flex flex-col gap-2">
      <header className="flex items-baseline justify-between gap-2">
        <h2 id="tmdb-results" className="text-sm font-semibold">
          En TMDB
        </h2>
        <span
          className="text-xs text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          {search.isFetching
            ? 'Buscando…'
            : results.length > 0
              ? `Página ${page} de ${totalPages}`
              : ''}
        </span>
      </header>

      {search.isLoading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {Array.from({ length: 10 }).map((_, index) => (
            <Skeleton key={index} className="aspect-[2/3] rounded-lg" />
          ))}
        </div>
      ) : search.isError ? (
        <Card className="flex flex-col items-start gap-2 bg-destructive/10 p-4">
          <p role="alert" className="text-sm text-destructive">
            {tmdbUserMessage(search.error)}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void search.refetch()}
          >
            Reintentar
          </Button>
        </Card>
      ) : results.length === 0 ? (
        <p className="rounded-lg bg-muted/40 p-6 text-center text-sm text-muted-foreground">
          TMDB no encontró nada para «{trimmed}». Prueba con el título original
          o con menos palabras.
        </p>
      ) : (
        <>
          <ul
            className={cn(
              'grid grid-cols-2 gap-4 transition-opacity sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5',
              stale && 'opacity-60',
            )}
            aria-busy={stale}
          >
            {results.map((candidate) => {
              const key = tmdbKey(candidate.tmdbId, candidate.mediaType)
              return (
                <li key={key} className="list-none">
                  <TmdbResultCard
                    candidate={candidate}
                    existing={catalogByTmdb.get(key) ?? null}
                    busy={busyKey === key}
                    onAdd={(scope) => add(candidate, scope)}
                    onSendTo={(item, scope) => sendTo(item, scope)}
                  />
                </li>
              )
            })}
          </ul>

          {totalPages > 1 ? (
            <nav
              aria-label="Páginas de resultados"
              className="flex items-center justify-center gap-2 py-2"
            >
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || search.isFetching}
                onClick={() => onPageChange(page - 1)}
              >
                <ChevronLeftIcon />
                Anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages || search.isFetching}
                onClick={() => onPageChange(page + 1)}
              >
                Siguiente
                <ChevronRightIcon />
              </Button>
            </nav>
          ) : null}
        </>
      )}
    </section>
  )
}

function TmdbResultCard({
  candidate,
  existing,
  busy,
  onAdd,
  onSendTo,
}: {
  candidate: TitleCandidate
  existing: CatalogItem | null
  busy: boolean
  onAdd: (scope: WatchlistScope) => void
  onSendTo: (item: CatalogItem, scope: WatchlistScope) => void
}) {
  const poster = posterUrl(candidate.posterPath, 300)
  const options = queueSendOptions(existing)

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card">
      <div className="relative aspect-[2/3] overflow-hidden bg-muted">
        {poster ? (
          <img
            loading="lazy"
            decoding="async"
            src={poster}
            alt={`Póster de ${candidate.title}`}
            className="size-full object-cover"
          />
        ) : (
          <div className="flex size-full items-center justify-center p-3">
            <span className="line-clamp-3 text-center text-sm font-semibold text-muted-foreground">
              {candidate.title}
            </span>
          </div>
        )}
        <span className="absolute top-1.5 left-1.5 rounded-md bg-background/75 px-1.5 py-0.5 text-[0.65rem] leading-none font-medium backdrop-blur-sm">
          {mediaTypeLabel(candidate.mediaType)}
        </span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1 p-3">
        <p className="line-clamp-2 text-sm leading-snug font-semibold">
          {candidate.title}
        </p>
        {candidate.originalTitle ? (
          <p className="line-clamp-1 text-xs text-muted-foreground">
            {candidate.originalTitle}
          </p>
        ) : null}
        <div className="mt-auto flex items-center gap-2 text-xs text-muted-foreground">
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
        {existing ? (
          <p className="line-clamp-1 text-xs font-medium text-primary">
            {placementLabel(existing)}
          </p>
        ) : null}
      </div>

      <div className="border-t border-border p-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              variant={existing ? 'secondary' : 'default'}
              className="w-full"
              disabled={busy}
            >
              {existing ? <CheckIcon /> : <PlusIcon />}
              {busy ? 'Guardando…' : existing ? 'En el catálogo' : 'Añadir'}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" className="w-56">
            {options.map((option) => (
              <DropdownMenuItem
                key={option.scope}
                onSelect={() =>
                  existing
                    ? onSendTo(existing, option.scope)
                    : onAdd(option.scope)
                }
              >
                <ListPlusIcon />
                {option.label}
              </DropdownMenuItem>
            ))}
            {existing ? (
              <>
                {options.length > 0 ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem asChild>
                  <Link
                    to="/app/title/$titleId"
                    params={{ titleId: existing.title.id }}
                    search={{
                      tmdbId: existing.title.tmdb_id,
                      mediaType: existing.title.media_type,
                    }}
                  >
                    <InfoIcon />
                    Ver detalle
                  </Link>
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </article>
  )
}
