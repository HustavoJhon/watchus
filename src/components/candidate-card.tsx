import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { InfoIcon, StarIcon } from 'lucide-react'
import { mediaTypeLabel } from '@/components/catalog'
import type { CatalogItem } from '@/lib/catalog'
import { posterUrl } from '@/lib/tmdb/config'
import type { TitleCandidate } from '@/lib/tmdb/mapper'
import { cn } from '@/lib/utils'

/**
 * Opens the information of a TMDB title: its page in the catalog when it is
 * already there, the TMDB one otherwise.
 */
export function CandidateLink({
  candidate,
  existing,
  className,
  children,
}: {
  candidate: Pick<TitleCandidate, 'tmdbId' | 'mediaType'>
  existing?: CatalogItem | null
  className?: string
  children: ReactNode
}) {
  const classes = cn(
    'outline-none focus-visible:ring-2 focus-visible:ring-ring',
    className,
  )
  return existing ? (
    <Link
      to="/app/title/$titleId"
      params={{ titleId: existing.title.id }}
      search={{ tmdbId: candidate.tmdbId, mediaType: candidate.mediaType }}
      className={classes}
    >
      {children}
    </Link>
  ) : (
    <Link
      to="/app/info/$mediaType/$tmdbId"
      params={{ mediaType: candidate.mediaType, tmdbId: candidate.tmdbId }}
      className={classes}
    >
      {children}
    </Link>
  )
}

export function TmdbScore({ value }: { value: number | null | undefined }) {
  if (value == null) return null
  return (
    <span
      role="img"
      className="inline-flex items-center gap-0.5"
      aria-label={`Valoración en TMDB: ${value.toLocaleString('es-ES')} de 10`}
    >
      <StarIcon className="size-3 fill-rating text-rating" />
      {value.toLocaleString('es-ES', { minimumFractionDigits: 1 })}
    </span>
  )
}

/** Poster, title and year of a TMDB title; the whole card opens its page. */
export function CandidateCard({ candidate }: { candidate: TitleCandidate }) {
  const poster = posterUrl(candidate.posterPath, 300)
  return (
    <CandidateLink candidate={candidate} className="group block rounded-lg">
      <div className="aspect-[2/3] overflow-hidden rounded-lg border border-border bg-muted">
        {poster ? (
          <img
            loading="lazy"
            decoding="async"
            src={poster}
            alt=""
            className="size-full object-cover transition-transform group-hover:scale-105"
          />
        ) : null}
      </div>
      <p className="mt-2 line-clamp-2 text-sm leading-snug font-semibold">
        {candidate.title}
      </p>
      <p className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
        <span>
          {mediaTypeLabel(candidate.mediaType)}
          {candidate.year ? ` · ${candidate.year}` : ''}
        </span>
        <TmdbScore value={candidate.voteAverage} />
      </p>
    </CandidateLink>
  )
}

/** Over a poster: says that touching it opens the information. */
export function InfoHint() {
  return (
    <span className="absolute right-1.5 bottom-1.5 flex items-center gap-1 rounded-md bg-background/80 px-1.5 py-1 text-[0.65rem] leading-none font-medium backdrop-blur-sm">
      <InfoIcon aria-hidden className="size-3" />
      Ver info
    </span>
  )
}
