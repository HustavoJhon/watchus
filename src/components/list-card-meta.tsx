import { ListStatusLine } from '@/components/catalog'
import { ProgressBar } from '@/components/series-progress'
import { useAuth } from '@/lib/auth'
import type { CatalogItem, WatchScope } from '@/lib/catalog'
import {
  episodeLabel,
  ownProgress,
  seriesProgress,
} from '@/lib/episode-progress'
import { useEpisodeProgress, useSeriesSummary } from '@/lib/queries'

/**
 * Card line under the year in a list: the viewer's status there and, for a
 * series they started in this list, a thin progress bar with where to go on.
 * The series summary is only asked for once there is progress to show.
 */
export function ListCardMeta({
  item,
  scope,
}: {
  item: CatalogItem
  scope: WatchScope
}) {
  const auth = useAuth()
  const progressQuery = useEpisodeProgress(auth.user)
  const watched = ownProgress(progressQuery.data?.get(item.title.id), scope)
  const isSeries = item.title.media_type === 'tv'
  const started = isSeries && watched != null && watched.size > 0
  const summaryQuery = useSeriesSummary(item.title.tmdb_id, started)

  const progress =
    started && summaryQuery.data
      ? seriesProgress(summaryQuery.data, watched)
      : null

  return (
    <span className="flex min-w-0 flex-col gap-1">
      <ListStatusLine item={item} scope={scope} />
      {progress && progress.total > 0 ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <ProgressBar
            className="flex-1"
            percent={progress.percent}
            label={`Progreso: ${progress.percent}%`}
          />
          <span className="shrink-0 tabular-nums">
            {progress.upToDate
              ? 'Al día'
              : progress.next
                ? episodeLabel(progress.next)
                : `${progress.percent}%`}
          </span>
        </span>
      ) : null}
    </span>
  )
}
