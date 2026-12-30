import { CandidateCard } from '@/components/candidate-card'
import { PosterRow } from '@/components/poster-row'
import { formatShortDate } from '@/lib/format'
import { backdropUrl, posterUrl } from '@/lib/tmdb/config'
import { trailerEmbedUrl } from '@/lib/tmdb/details'
import type { TitleDetails } from '@/lib/tmdb/details'
import type { TitleCandidate } from '@/lib/tmdb/mapper'
import type { TmdbMediaType } from '@/lib/tmdb/types'

/** Pieces shared by the page of a catalog title and the one of any TMDB title. */

export function TitleBackdrop({ path }: { path: string | null }) {
  const backdrop = backdropUrl(path, 1280)
  if (!backdrop) return null
  return (
    <div className="relative -mx-4 -mt-4 h-48 overflow-hidden sm:-mx-6 sm:-mt-6 sm:h-72 lg:rounded-b-2xl">
      <img
        src={backdrop}
        alt=""
        className="size-full object-cover"
        fetchPriority="high"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-background to-background/20" />
    </div>
  )
}

function seasonsText(details: TitleDetails): string | null {
  const seasons = details.seasons.filter((season) => season.seasonNumber > 0)
  if (seasons.length === 0) return null
  const episodes = seasons.reduce((sum, s) => sum + s.episodeCount, 0)
  return `${seasons.length} ${seasons.length === 1 ? 'temporada' : 'temporadas'} · ${episodes} episodios`
}

export function TitleFacts({
  details,
  mediaType,
}: {
  details: TitleDetails
  mediaType: TmdbMediaType
}) {
  const facts: Array<[string, string | null]> = [
    [
      'Duración',
      details.runtimeMinutes ? `${details.runtimeMinutes} min` : null,
    ],
    ['Temporadas', seasonsText(details)],
    [
      'Estreno',
      details.releaseDate
        ? formatShortDate(`${details.releaseDate}T12:00:00`)
        : null,
    ],
    ['Dirección', mediaType === 'movie' ? details.director : null],
    ['Creación', details.creators.filter(Boolean).join(', ') || null],
  ]
  const known = facts.filter(([, value]) => value)
  if (known.length === 0) return null
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
      {known.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function TitleTrailer({
  trailerKey,
  title,
}: {
  trailerKey: string | null
  title: string
}) {
  if (!trailerKey) return null
  return (
    <div className="aspect-video max-w-3xl overflow-hidden rounded-lg border border-border">
      <iframe
        src={trailerEmbedUrl(trailerKey)}
        loading="lazy"
        className="size-full"
        title={`Tráiler de ${title}`}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />
    </div>
  )
}

export function TitleCast({ cast }: { cast: TitleDetails['cast'] }) {
  if (cast.length === 0) return null
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">Reparto</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {cast.map((member) => {
          const photo = posterUrl(member.photoPath, 185)
          return (
            <li
              key={`${member.name}-${member.character}`}
              className="flex items-center gap-3"
            >
              <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted font-semibold text-muted-foreground">
                {photo ? (
                  <img
                    src={photo}
                    alt=""
                    loading="lazy"
                    className="size-full object-cover"
                  />
                ) : (
                  member.name.slice(0, 1)
                )}
              </span>
              <span className="min-w-0 text-sm">
                <span className="block truncate font-medium">
                  {member.name}
                </span>
                {member.character ? (
                  <span className="block truncate text-xs text-muted-foreground">
                    {member.character}
                  </span>
                ) : null}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function SimilarTitles({ similar }: { similar: TitleCandidate[] }) {
  if (similar.length === 0) return null
  return (
    <PosterRow title="También te puede gustar">
      {similar.map((candidate) => (
        <CandidateCard key={candidate.tmdbId} candidate={candidate} />
      ))}
    </PosterRow>
  )
}
