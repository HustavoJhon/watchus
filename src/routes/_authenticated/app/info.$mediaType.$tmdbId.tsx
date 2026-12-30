import {
  createFileRoute,
  notFound,
  useNavigate,
  useRouter,
} from '@tanstack/react-router'
import { useEffect } from 'react'
import { ArrowLeftIcon, ListPlusIcon } from 'lucide-react'
import { TmdbScore } from '@/components/candidate-card'
import { mediaTypeLabel } from '@/components/catalog'
import {
  SimilarTitles,
  TitleBackdrop,
  TitleCast,
  TitleFacts,
  TitleTrailer,
} from '@/components/title-details'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth'
import {
  useAddCandidate,
  useCatalog,
  useListScopes,
  useTitleDetails,
} from '@/lib/queries'
import { posterUrl } from '@/lib/tmdb/config'
import { tmdbUserMessage } from '@/lib/tmdb/errors'
import { watchlistScopeLabel } from '@/lib/watchlist'

/** Information of any TMDB title, before (or without) adding it to a list. */
export const Route = createFileRoute(
  '/_authenticated/app/info/$mediaType/$tmdbId',
)({
  params: {
    parse: (raw) => {
      const tmdbId = Number(raw.tmdbId)
      if (raw.mediaType !== 'movie' && raw.mediaType !== 'tv') throw notFound()
      if (!Number.isInteger(tmdbId) || tmdbId <= 0) throw notFound()
      return { mediaType: raw.mediaType as 'movie' | 'tv', tmdbId }
    },
    stringify: ({ mediaType, tmdbId }) => ({
      mediaType,
      tmdbId: String(tmdbId),
    }),
  },
  component: InfoPage,
})

function InfoPage() {
  const { mediaType, tmdbId } = Route.useParams()
  const auth = useAuth()
  const navigate = useNavigate()
  const router = useRouter()
  const scopes = useListScopes(auth.user)
  const catalogQuery = useCatalog(auth.user)
  const detailsQuery = useTitleDetails(tmdbId, mediaType)
  const { add, isPending } = useAddCandidate(auth.user)

  // In the catalog (also right after adding it): its own page has the status,
  // the rating and the episodes.
  const titleId = catalogQuery.data?.find(
    ({ title }) => title.tmdb_id === tmdbId && title.media_type === mediaType,
  )?.title.id
  useEffect(() => {
    if (!titleId) return
    void navigate({
      to: '/app/title/$titleId',
      params: { titleId },
      search: { tmdbId, mediaType },
      replace: true,
    })
  }, [titleId, tmdbId, mediaType, navigate])

  if (detailsQuery.isPending || catalogQuery.isLoading || titleId) {
    return <Skeleton className="h-96 w-full rounded-lg" />
  }

  if (detailsQuery.isError) {
    return (
      <Card className="flex flex-col items-start gap-2 bg-destructive/10 p-4">
        <p role="alert" className="text-sm text-destructive">
          {tmdbUserMessage(detailsQuery.error)}
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void detailsQuery.refetch()}
        >
          Reintentar
        </Button>
      </Card>
    )
  }

  const details = detailsQuery.data
  const { candidate } = details
  const poster = posterUrl(candidate.posterPath, 500)

  return (
    <div className="flex flex-1 flex-col gap-8">
      <TitleBackdrop path={candidate.backdropPath} />
      <div className="flex flex-col gap-6 sm:flex-row">
        {poster ? (
          <img
            src={poster}
            alt={`Póster de ${candidate.title}`}
            className="relative aspect-[2/3] w-40 shrink-0 self-start rounded-lg border border-border object-cover sm:w-56"
          />
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2 self-start text-muted-foreground"
            onClick={() =>
              router.history.canGoBack()
                ? router.history.back()
                : void navigate({ to: '/app/search', search: { q: '' } })
            }
          >
            <ArrowLeftIcon />
            Volver
          </Button>
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-balance">
              {candidate.title}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
              {candidate.originalTitle ? (
                <span>{candidate.originalTitle}</span>
              ) : null}
              {candidate.year ? <span>{candidate.year}</span> : null}
              <TmdbScore value={candidate.voteAverage} />
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge variant="secondary">{mediaTypeLabel(mediaType)}</Badge>
            {candidate.genres.map((genre) => (
              <Badge key={genre} variant="outline">
                {genre}
              </Badge>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {scopes.map((scope) => (
              <Button
                key={scope}
                type="button"
                size="lg"
                variant={scope === scopes[0] ? 'default' : 'secondary'}
                disabled={isPending}
                onClick={() => add(candidate, scope)}
              >
                <ListPlusIcon />
                Añadir a {watchlistScopeLabel(scope)}
              </Button>
            ))}
          </div>
          {details.tagline ? (
            <p className="text-muted-foreground italic">{details.tagline}</p>
          ) : null}
          <p className="max-w-prose leading-relaxed">
            {candidate.overview || 'Sin sinopsis disponible.'}
          </p>
          <TitleFacts details={details} mediaType={mediaType} />
        </div>
      </div>
      <TitleTrailer trailerKey={details.trailerKey} title={candidate.title} />
      <TitleCast cast={details.cast} />
      <SimilarTitles similar={details.similar} />
    </div>
  )
}
