import type { ReactNode } from 'react'
import { backdropUrl, posterUrl } from '@/lib/tmdb/config'

/** The one title Inicio puts first, over its own artwork. */
export function HomeHero({
  label,
  title,
  overview,
  backdropPath,
  posterPath,
  meta,
  children,
}: {
  /** Why it is here: «Continuar viendo», «Lo siguiente en Hogar». */
  label: string
  title: string
  overview?: string | null
  backdropPath: string | null
  posterPath: string | null
  meta?: ReactNode
  children: ReactNode
}) {
  const image = backdropUrl(backdropPath, 1280) ?? posterUrl(posterPath, 780)
  return (
    <section
      aria-label={label}
      className="relative isolate flex min-h-80 flex-col justify-end overflow-hidden rounded-2xl bg-card sm:min-h-96"
    >
      {image ? (
        <img
          src={image}
          alt=""
          fetchPriority="high"
          className="absolute inset-0 -z-20 size-full object-cover object-top"
        />
      ) : null}
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-background via-background/75 to-background/10" />
      <div className="flex max-w-2xl flex-col gap-3 p-5 sm:p-8">
        <p className="text-sm font-medium text-watchlist">{label}</p>
        <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-5xl">
          {title}
        </h2>
        {meta ? <div className="max-w-xs text-sm">{meta}</div> : null}
        {overview ? (
          <p className="line-clamp-2 text-sm text-foreground/85 sm:line-clamp-3">
            {overview}
          </p>
        ) : null}
        <div className="mt-1 flex flex-wrap gap-2">{children}</div>
      </div>
    </section>
  )
}
