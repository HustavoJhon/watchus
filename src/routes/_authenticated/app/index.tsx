import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowRightIcon,
  InfoIcon,
  PlayIcon,
  SearchIcon,
  TvIcon,
} from 'lucide-react'
import { CandidateCard, CandidateLink } from '@/components/candidate-card'
import { TitleCard, statusLabel } from '@/components/catalog'
import { HomeHero } from '@/components/home-hero'
import { ListCardMeta } from '@/components/list-card-meta'
import { PosterRow } from '@/components/poster-row'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { UserAvatar } from '@/components/user-avatar'
import { WatchTonight } from '@/components/watch-tonight'
import { useAuth } from '@/lib/auth'
import type { CatalogItem, WatchScope } from '@/lib/catalog'
import { continueWatching } from '@/lib/continue-watching'
import type { ContinueEntry } from '@/lib/continue-watching'
import { formatRelativeTime } from '@/lib/format'
import { listName, listOfScope, listSearch } from '@/lib/lists'
import {
  useAllReviews,
  useCatalog,
  useEpisodeProgress,
  useHouseholdContext,
  useListScopes,
  useWatchTonight,
} from '@/lib/queries'
import { indexByTmdb, tmdbKey } from '@/lib/recent'
import type { ReviewRow } from '@/lib/reviews'
import type { TitleCandidate } from '@/lib/tmdb/mapper'
import { watchlistSections } from '@/lib/watchlist'
import type { WatchlistSections } from '@/lib/watchlist'

export const Route = createFileRoute('/_authenticated/app/')({
  component: DashboardPage,
})

interface ActivityEvent {
  at: string
  text: string
  userId: string
  who: string
}

/**
 * Recent household activity, derived in memory from the catalog state rows and
 * the household reviews (both already cached by useCatalog/useAllReviews).
 */
function buildActivity(
  items: CatalogItem[],
  reviews: ReviewRow[],
  selfId: string,
  partnerId: string | null,
  nameFor: (userId: string) => string | null,
): ActivityEvent[] {
  const events: ActivityEvent[] = []
  for (const item of items) {
    const title = `«${item.title.title}»`
    const rows = [
      { at: item.ownUpdatedAt, status: item.ownStatus, id: selfId },
      { at: item.partnerUpdatedAt, status: item.partnerStatus, id: partnerId },
    ]
    for (const row of rows) {
      if (!row.at || !row.status || !row.id) continue
      const label = statusLabel(row.status)
      const who = nameFor(row.id)
      if (!label || !who) continue
      events.push({
        at: row.at,
        text: `${who} marcó ${title} como ${label}`,
        userId: row.id,
        who,
      })
    }
  }
  const titleById = new Map(
    items.map((item) => [item.title.id, item.title.title]),
  )
  for (const review of reviews) {
    const title = titleById.get(review.title_id)
    if (!title) continue
    const who = nameFor(review.user_id) ?? 'Alguien'
    events.push({
      at: review.updated_at,
      text: `${who} escribió una reseña de «${title}»`,
      userId: review.user_id,
      who,
    })
  }
  return events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
}

function greeting(hour = new Date().getHours()): string {
  if (hour >= 6 && hour < 13) return 'Buenos días'
  return hour >= 13 && hour < 21 ? 'Buenas tardes' : 'Buenas noches'
}

function ListLink({ scope }: { scope: WatchScope }) {
  return (
    <Button asChild variant="ghost" size="sm">
      <Link
        to="/app/lista/$list"
        params={{ list: listOfScope(scope) }}
        search={listSearch()}
      >
        Ver todo
        <ArrowRightIcon />
      </Link>
    </Button>
  )
}

function DashboardPage() {
  const auth = useAuth()
  const catalogQuery = useCatalog(auth.user)
  const reviewsQuery = useAllReviews(auth.user)
  const progressQuery = useEpisodeProgress(auth.user)
  const { household, profile, secondMember, members } = useHouseholdContext(
    auth.user,
  )
  const scopes = useListScopes(auth.user)
  // The same request the assistant makes for someone without history.
  const popularQuery = useWatchTonight('different', [], 0, true)

  const items = catalogQuery.data ?? []
  const sections = watchlistSections(items)
  const watching = continueWatching(items, progressQuery.data)

  const saved = indexByTmdb(items)
  const popular = (popularQuery.data ?? [])
    .map(({ candidate }) => candidate)
    .filter(({ tmdbId, mediaType }) => !saved.has(tmdbKey(tmdbId, mediaType)))

  const activity = buildActivity(
    items,
    reviewsQuery.data ?? [],
    auth.user?.id ?? '',
    secondMember?.id ?? null,
    (userId) =>
      members.find((member) => member.id === userId)?.display_name ?? null,
  )

  return (
    <div className="flex flex-1 flex-col gap-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {greeting()}
            {profile ? `, ${profile.display_name}` : ''}
          </h1>
          <p className="text-sm text-muted-foreground">
            {household
              ? secondMember
                ? `${household.name} · ${secondMember.display_name} y tú`
                : household.name
              : 'Tus películas y series'}
          </p>
        </div>
        {household && !secondMember ? (
          <Button asChild variant="outline">
            <Link to="/app/hogar">
              Invita a tu pareja
              <ArrowRightIcon />
            </Link>
          </Button>
        ) : profile && !profile.household_id ? (
          <Button asChild variant="outline">
            <Link to="/onboarding">
              Crear un hogar
              <ArrowRightIcon />
            </Link>
          </Button>
        ) : null}
      </header>

      {catalogQuery.isLoading ? (
        <Skeleton className="h-96 w-full rounded-2xl" />
      ) : catalogQuery.isError ? (
        <Card className="flex flex-col items-start gap-2 bg-destructive/10 p-4">
          <p role="alert" className="text-sm text-destructive">
            No se pudieron cargar tus títulos.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void catalogQuery.refetch()}
          >
            Reintentar
          </Button>
        </Card>
      ) : (
        <>
          <Featured
            watching={watching[0]}
            sections={sections}
            popular={popular}
            loading={popularQuery.isLoading}
          />

          {watching.length > 1 ? (
            <PosterRow title="Continuar viendo">
              {watching.slice(1, 11).map(({ item, scope }) => (
                <TitleCard
                  key={item.title.id}
                  item={item}
                  meta={<ListCardMeta item={item} scope={scope} />}
                />
              ))}
            </PosterRow>
          ) : null}

          <WatchTonight items={items} />

          {scopes.map((scope) =>
            sections[scope].length > 0 ? (
              <PosterRow
                key={scope}
                title={scope === 'shared' ? 'Para ver juntos' : 'Para ti'}
                action={<ListLink scope={scope} />}
              >
                {sections[scope].slice(0, 10).map((item) => (
                  <TitleCard
                    key={item.title.id}
                    item={item}
                    position={
                      scope === 'shared'
                        ? item.sharedPosition
                        : item.personalPosition
                    }
                    meta={<ListCardMeta item={item} scope={scope} />}
                  />
                ))}
              </PosterRow>
            ) : null,
          )}
        </>
      )}

      {popular.length > 0 ? (
        <PosterRow
          title="Populares esta semana"
          action={
            <Button asChild variant="ghost" size="sm">
              <Link to="/app/search" search={{ q: '' }}>
                Descubrir más
                <ArrowRightIcon />
              </Link>
            </Button>
          }
        >
          {popular.slice(0, 14).map((candidate) => (
            <CandidateCard
              key={`${candidate.mediaType}:${candidate.tmdbId}`}
              candidate={candidate}
            />
          ))}
        </PosterRow>
      ) : null}

      {activity.length > 0 ? (
        <section aria-labelledby="actividad" className="flex flex-col gap-3">
          <h2 id="actividad" className="text-lg font-semibold">
            Actividad reciente
          </h2>
          <ol className="flex flex-col gap-4">
            {activity.map((event) => (
              <li
                key={`${event.at}-${event.text}`}
                className="flex items-center gap-3 text-sm"
              >
                <UserAvatar id={event.userId} name={event.who} size="sm" />
                <span className="min-w-0 flex-1">{event.text}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {formatRelativeTime(event.at)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  )
}

/**
 * What to open first: the title being watched, else the next one in a list,
 * else (a new user) something popular.
 */
function Featured({
  watching,
  sections,
  popular,
  loading,
}: {
  watching: ContinueEntry | undefined
  sections: WatchlistSections
  popular: TitleCandidate[]
  loading: boolean
}) {
  const next = sections.shared[0] ?? sections.personal[0]
  const item = watching?.item ?? next
  if (item) {
    const scope: WatchScope =
      watching?.scope ?? (sections.shared[0] ? 'shared' : 'personal')
    return (
      <HomeHero
        label={
          watching ? 'Continuar viendo' : `Lo siguiente en ${listName(scope)}`
        }
        title={item.title.title}
        overview={item.title.overview}
        backdropPath={item.title.backdrop_path}
        posterPath={item.title.poster_path}
        meta={<ListCardMeta item={item} scope={scope} />}
      >
        <Button asChild size="lg">
          <Link
            to="/app/title/$titleId"
            params={{ titleId: item.title.id }}
            search={{
              tmdbId: item.title.tmdb_id,
              mediaType: item.title.media_type,
            }}
          >
            {watching ? <PlayIcon /> : <InfoIcon />}
            {watching ? 'Continuar' : 'Ver información'}
          </Link>
        </Button>
        <Button asChild size="lg" variant="secondary">
          <Link to="/app/donde-ver">
            <TvIcon />
            Dónde ver
          </Link>
        </Button>
      </HomeHero>
    )
  }

  if (loading) return <Skeleton className="h-96 w-full rounded-2xl" />
  // Not one of the first five: the assistant below picks among those.
  const candidate = popular[5] ?? popular[0]
  if (!candidate) return null
  return (
    <HomeHero
      label="Popular esta semana"
      title={candidate.title}
      overview={candidate.overview}
      backdropPath={candidate.backdropPath}
      posterPath={candidate.posterPath}
    >
      <Button asChild size="lg">
        <CandidateLink candidate={candidate}>
          <InfoIcon />
          Ver información
        </CandidateLink>
      </Button>
      <Button asChild size="lg" variant="secondary">
        <Link to="/app/search" search={{ q: '' }}>
          <SearchIcon />
          Buscar un título
        </Link>
      </Button>
    </HomeHero>
  )
}
