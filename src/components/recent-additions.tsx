import { Link } from '@tanstack/react-router'
import { TitleCard } from '@/components/catalog'
import { SendToQueueMenu } from '@/components/title-actions'
import { useAuth } from '@/lib/auth'
import { addedAtOf } from '@/lib/catalog'
import type { CatalogItem } from '@/lib/catalog'
import { catalogSearch } from '@/lib/catalog-filter'
import { useCatalogMutations } from '@/lib/queries'
import {
  addedLabel,
  groupRecent,
  isNewlyAdded,
  queueMemberships,
  sortByAddedAt,
} from '@/lib/recent'
import { toast } from '@/lib/toast'
import { watchlistScopeLabel } from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'

/** How many of the latest additions this view lists before pointing to the library. */
export const RECENT_LIMIT = 48

/** «Hoy · Para el hogar #3 · Solo para mí #1» */
function metaLine(item: CatalogItem, now: Date): string {
  const parts = [addedLabel(addedAtOf(item), now)]
  for (const membership of queueMemberships(item)) {
    parts.push(
      membership.position != null
        ? `${watchlistScopeLabel(membership.scope)} #${membership.position}`
        : watchlistScopeLabel(membership.scope),
    )
  }
  return parts.join(' · ')
}

/**
 * «Recientes»: the latest incorporations, newest first and grouped by period.
 *
 * The date shown is when the household added the title, which says nothing
 * about priority: a title added today keeps whatever place it has in a queue
 * (the queue chips show it), and sending it to a queue puts it at the end.
 * A title in both queues appears once, with both memberships.
 */
export function RecentAdditions({ items }: { items: CatalogItem[] }) {
  const auth = useAuth()
  const mutations = useCatalogMutations(auth.user)
  const now = new Date()
  const latest = sortByAddedAt(items).slice(0, RECENT_LIMIT)
  const groups = groupRecent(latest, now)

  function sendTo(item: CatalogItem, scope: WatchlistScope) {
    mutations.queue.mutate(
      { titleId: item.title.id, scope },
      {
        onSuccess: () =>
          toast({
            title: `Añadido al final de ${watchlistScopeLabel(scope)}`,
            description: item.title.title,
          }),
        onError: () =>
          toast({
            title: 'No se pudo añadir a la lista',
            description: item.title.title,
          }),
      },
    )
  }

  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <section
          key={group.bucket}
          className="flex flex-col gap-3"
          aria-labelledby={`recent-${group.bucket}`}
        >
          <h2
            id={`recent-${group.bucket}`}
            className="text-sm font-medium text-muted-foreground"
          >
            {group.label}
          </h2>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {group.items.map((item) => (
              <li key={item.title.id} className="list-none">
                <TitleCard
                  item={item}
                  badge={
                    isNewlyAdded(item, now) ? (
                      <span className="rounded-md bg-primary px-1.5 py-0.5 text-[0.65rem] leading-none font-semibold text-primary-foreground">
                        Nuevo
                      </span>
                    ) : null
                  }
                  meta={metaLine(item, now)}
                  menu={
                    <SendToQueueMenu
                      item={item}
                      disabled={mutations.queue.isPending}
                      onSendTo={(scope) => sendTo(item, scope)}
                    />
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {items.length > RECENT_LIMIT ? (
        <p className="text-center text-xs text-muted-foreground">
          Estas son las últimas {RECENT_LIMIT} incorporaciones.{' '}
          <Link
            to="/app/catalog"
            search={catalogSearch({ view: 'library' })}
            className="font-medium text-primary"
          >
            Ver toda la biblioteca
          </Link>
        </p>
      ) : null}
    </div>
  )
}
