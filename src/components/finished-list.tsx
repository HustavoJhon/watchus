import { memo } from 'react'
import { ChevronDownIcon, RotateCcwIcon } from 'lucide-react'
import { TitleCard } from '@/components/catalog'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import type { CatalogItem, WatchScope } from '@/lib/catalog'
import { formatShortDate } from '@/lib/format'
import { describeListError } from '@/lib/list-messages'
import { useCatalogMutations } from '@/lib/queries'
import { toast } from '@/lib/toast'
import { finishedInScope, watchlistScopeLabel } from '@/lib/watchlist'

const LIMIT = 24

/**
 * «Terminados»: what the viewer finished in this list, collapsed by default.
 * «Ver otra vez» queues it again at the end; its date, rating and review stay.
 */
export const FinishedList = memo(function FinishedList({
  scope,
  items,
}: {
  scope: WatchScope
  items: CatalogItem[]
}) {
  const auth = useAuth()
  const mutations = useCatalogMutations(auth.user)
  const finished = finishedInScope(items, scope)
  if (finished.length === 0) return null

  const name = watchlistScopeLabel(scope)

  function again(item: CatalogItem) {
    mutations.queue.mutate(
      { titleId: item.title.id, scope },
      {
        onSuccess: () =>
          toast({
            title: `De vuelta al final de ${name}`,
            description: item.title.title,
          }),
        onError: (error) =>
          toast({
            title: `No se pudo añadir a ${name}`,
            description: describeListError(error, item.title.title),
            variant: 'destructive',
          }),
      },
    )
  }

  return (
    <details className="group rounded-lg border border-border">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <span>
          Terminados
          <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
            {finished.length}
          </span>
        </span>
        <ChevronDownIcon className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <ul className="grid grid-cols-2 gap-3 border-t border-border p-3 min-[420px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-6">
        {finished.slice(0, LIMIT).map((item) => {
          const own = scope === 'shared' ? item.ownShared : item.ownPersonal
          return (
            <li key={item.title.id} className="flex list-none flex-col gap-1.5">
              <TitleCard
                item={item}
                meta={
                  own?.completedAt
                    ? `Visto el ${formatShortDate(own.completedAt)}`
                    : 'Visto'
                }
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="text-muted-foreground"
                disabled={mutations.queue.isPending}
                onClick={() => again(item)}
              >
                <RotateCcwIcon />
                Ver otra vez
              </Button>
            </li>
          )
        })}
      </ul>
      {finished.length > LIMIT ? (
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          Y {finished.length - LIMIT} más. Búscalos en Búsqueda para volver a
          verlos.
        </p>
      ) : null}
    </details>
  )
})
