import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { HeartIcon, Trash2Icon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { RatingPicker, StateBadge, mediaTypeLabel } from '@/components/catalog'
import { ListStatusPanel } from '@/components/list-status-panel'
import { RemoveTitleDialog } from '@/components/remove-title-dialog'
import {
  SimilarTitles,
  TitleBackdrop,
  TitleCast,
  TitleFacts,
  TitleTrailer,
} from '@/components/title-details'
import { ReviewsSection } from '@/components/reviews'
import { EpisodesSection } from '@/components/episodes'
import { cn } from '@/lib/utils'
import { useAuth } from '@/lib/auth'
import { listOfScope, listSearch } from '@/lib/lists'
import { addedAtOf } from '@/lib/catalog'
import { addedLabel } from '@/lib/recent'
import {
  useCatalog,
  useCatalogMutations,
  useListScopes,
  useTitleDetails,
} from '@/lib/queries'
import { formatShortDate } from '@/lib/format'
import { posterUrl } from '@/lib/tmdb/config'
import { tmdbUserMessage } from '@/lib/tmdb/errors'
import type { TmdbMediaType } from '@/lib/tmdb/types'

export const Route = createFileRoute('/_authenticated/app/title/$titleId')({
  validateSearch: (search: Record<string, unknown>) => ({
    tmdbId:
      typeof search.tmdbId === 'number'
        ? search.tmdbId
        : typeof search.tmdbId === 'string' && search.tmdbId !== ''
          ? Number.parseInt(search.tmdbId, 10)
          : undefined,
    mediaType:
      search.mediaType === 'movie' || search.mediaType === 'tv'
        ? (search.mediaType as TmdbMediaType)
        : undefined,
  }),
  component: TitleDetailPage,
})

function TitleDetailPage() {
  const { titleId } = Route.useParams()
  const { tmdbId, mediaType } = Route.useSearch()
  const auth = useAuth()
  const navigate = useNavigate()
  const catalogQuery = useCatalog(auth.user)
  const mutations = useCatalogMutations(auth.user)
  const mainScope = useListScopes(auth.user)[0]

  const item = catalogQuery.data?.find((entry) => entry.title.id === titleId)

  const detailsQuery = useTitleDetails(tmdbId, mediaType)

  const busy = mutations.rate.isPending || mutations.favorite.isPending

  if ((catalogQuery.isLoading || catalogQuery.isFetching) && !item) {
    return <Skeleton className="h-96 w-full rounded-lg" />
  }

  if (!item) {
    return (
      <Card className="bg-muted/40 p-8 text-center text-sm text-muted-foreground">
        Este título no está en tu catálogo.{' '}
        <Link
          to="/app/search"
          search={{ q: '' }}
          className="font-medium text-primary"
        >
          Búscalo para añadirlo
        </Link>
        .
      </Card>
    )
  }

  const localTitleId = item.title.id
  const detail = detailsQuery.data
  const poster = posterUrl(item.title.poster_path, 500)

  const myStatus = item.ownStatus
  const myWatchedAt = item.ownWatchedAt
  const byBoth =
    item.ownStatus === 'watched' && item.partnerStatus === 'watched'

  return (
    <div className="flex flex-1 flex-col gap-4">
      <TitleBackdrop path={item.title.backdrop_path} />

      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="w-40 shrink-0 self-start overflow-hidden rounded-lg border border-border bg-muted">
          {poster ? (
            <img
              src={poster}
              alt={`Póster de ${item.title.title}`}
              className="w-full"
            />
          ) : (
            <div className="flex aspect-[2/3] items-center justify-center p-3">
              <span className="text-sm font-semibold text-muted-foreground">
                {item.title.title}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold">{item.title.title}</h1>
              {item.title.year ? (
                <span className="text-muted-foreground">{item.title.year}</span>
              ) : null}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Badge variant="secondary">
                {mediaTypeLabel(mediaType ?? item.title.media_type)}
              </Badge>
              {item.title.genres.map((genre) => (
                <Badge key={genre} variant="outline">
                  {genre}
                </Badge>
              ))}
              {byBoth ? <StateBadge status="watched" /> : null}
              {myStatus ? <StateBadge status={myStatus} /> : null}
            </div>
          </div>

          <p className="text-sm text-muted-foreground">
            {detail?.tagline ? (
              <span className="italic">«{detail.tagline}» </span>
            ) : null}
            {item.title.overview || 'Sin sinopsis disponible.'}
          </p>

          {detail ? (
            <TitleFacts details={detail} mediaType={item.title.media_type} />
          ) : null}

          {myWatchedAt ? (
            <p className="text-xs text-muted-foreground">
              La viste el {formatShortDate(myWatchedAt)}
              {byBoth ? '. ¡Tu pareja también!' : ''}
            </p>
          ) : null}

          <TitleTrailer
            trailerKey={detail?.trailerKey ?? null}
            title={item.title.title}
          />

          <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <p className="text-xs font-medium text-muted-foreground">
              Tu relación con este título
            </p>
            <p className="text-xs text-muted-foreground">
              Añadido {addedLabel(addedAtOf(item)).toLowerCase()}
            </p>
            <ListStatusPanel item={item} />
            <div className="flex items-center justify-between gap-2">
              <RatingPicker
                rating={item.ownRating}
                disabled={busy}
                onChange={(rating) =>
                  mutations.rate.mutate({ titleId: localTitleId, rating })
                }
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                aria-pressed={item.ownFavorite}
                aria-label={
                  item.ownFavorite ? 'Quitar de favoritos' : 'Marcar favorito'
                }
                className={cn(
                  item.ownFavorite &&
                    'border-favorite/40 bg-favorite/15 text-favorite hover:bg-favorite/20 hover:text-favorite',
                )}
                onClick={() =>
                  mutations.favorite.mutate({
                    titleId: localTitleId,
                    favorite: !item.ownFavorite,
                  })
                }
              >
                <HeartIcon
                  className={item.ownFavorite ? 'fill-current' : undefined}
                />
                Favorito
              </Button>
            </div>
            {item.ownUpdatedAt ? (
              <div className="border-t border-border pt-2">
                <RemoveTitleDialog
                  item={item}
                  onRemoved={() =>
                    void navigate({
                      to: '/app/lista/$list',
                      params: { list: listOfScope(mainScope) },
                      search: listSearch(),
                    })
                  }
                  trigger={
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2Icon className="size-4" />
                      Quitar del catálogo
                    </Button>
                  }
                />
              </div>
            ) : null}
          </div>

          {detail && item.title.media_type === 'tv' ? (
            <EpisodesSection item={item} series={detail} />
          ) : null}

          {detail ? <TitleCast cast={detail.cast} /> : null}

          <ReviewsSection titleId={localTitleId} />
        </div>
      </div>

      {detail ? <SimilarTitles similar={detail.similar} /> : null}

      {detailsQuery.isLoading ? (
        <Skeleton className="h-48 w-full rounded-lg" />
      ) : null}

      {detailsQuery.isError ? (
        <Card className="bg-destructive/10 p-4">
          <p role="alert" className="text-sm text-destructive">
            {tmdbUserMessage(detailsQuery.error)}
          </p>
        </Card>
      ) : null}
    </div>
  )
}
