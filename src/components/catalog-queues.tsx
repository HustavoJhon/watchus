import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRightIcon } from 'lucide-react'
import { ReorderBoard } from '@/components/catalog-board'
import { QueueActionsMenu } from '@/components/title-actions'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useAuth } from '@/lib/auth'
import type { CatalogItem, WatchStatus } from '@/lib/catalog'
import { catalogSearch, filterCatalog } from '@/lib/catalog-filter'
import type { CatalogFilters } from '@/lib/catalog-filter'
import {
  availableQueueMoves,
  planQueueMove,
  reorderWithSubset,
} from '@/lib/catalog-order'
import type { QueueMove } from '@/lib/catalog-order'
import { useCatalogMutations } from '@/lib/queries'
import { describeReorderError } from '@/lib/reorder-error'
import { toast } from '@/lib/toast'
import {
  WATCHLIST_SCOPES,
  pendingInScope,
  watchlistCountLabel,
  watchlistScopeLabel,
} from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'

const scopeHints: Record<WatchlistScope, string> = {
  shared: 'Lo que vais a ver juntos. Los dos veis y ordenáis esta lista.',
  personal: 'Solo tú la ves. Tu pareja no sabe qué hay aquí.',
}

/**
 * «Por ver»: the two queues, each in its own priority order (#1 = next).
 *
 * Filters and search only hide cards; they never change a queue's order.
 * Every move submits that queue's full order (see `planQueueMove`), and while a
 * queue is being saved its controls are disabled, so two reorders of the same
 * queue can never race each other.
 */
export function CatalogQueues({
  items,
  filters,
}: {
  items: CatalogItem[]
  filters: CatalogFilters
}) {
  const auth = useAuth()
  const mutations = useCatalogMutations(auth.user)
  const [announcement, setAnnouncement] = useState('')

  // Search, type and favorites narrow what is visible; the status is implied
  // (pending) and the scope picks which sections to show.
  const visibleItems = filterCatalog(items, {
    ...filters,
    status: 'all',
    scope: 'all',
  })
  const narrowed =
    filters.type !== 'all' ||
    filters.favorites !== 'all' ||
    filters.query.trim() !== ''
  const scopes =
    filters.scope === 'all'
      ? WATCHLIST_SCOPES
      : [filters.scope as WatchlistScope]

  const reorderMutation = (scope: WatchlistScope) =>
    scope === 'shared' ? mutations.reorderShared : mutations.reorderPersonal

  function submitOrder(
    scope: WatchlistScope,
    orderedIds: string[],
    movedId: string,
  ) {
    const movedTitle =
      items.find((item) => item.title.id === movedId)?.title.title ??
      'El título'
    reorderMutation(scope).mutate(orderedIds, {
      onSuccess: () =>
        setAnnouncement(
          `${movedTitle} ahora es #${orderedIds.indexOf(movedId) + 1} en ${watchlistScopeLabel(scope)}.`,
        ),
      onError: (error) =>
        toast({
          title:
            scope === 'shared'
              ? 'No se pudo ordenar la lista del hogar'
              : 'No se pudo ordenar tu lista personal',
          description: describeReorderError(error),
        }),
    })
  }

  function idsOf(list: CatalogItem[]) {
    return list.map((item) => item.title.id)
  }

  function onDrag(scope: WatchlistScope, from: number, to: number) {
    const full = idsOf(pendingInScope(items, scope))
    const visible = idsOf(pendingInScope(visibleItems, scope))
    const next = reorderWithSubset(full, visible, from, to)
    submitOrder(scope, next, visible[from])
  }

  function onMove(scope: WatchlistScope, titleId: string, move: QueueMove) {
    const next = planQueueMove(
      idsOf(pendingInScope(items, scope)),
      idsOf(pendingInScope(visibleItems, scope)),
      titleId,
      move,
    )
    if (next) submitOrder(scope, next, titleId)
  }

  function onSendTo(item: CatalogItem, scope: WatchlistScope) {
    mutations.queue.mutate(
      { titleId: item.title.id, scope },
      {
        onSuccess: () =>
          toast({
            title: `Enviado al final de ${watchlistScopeLabel(scope)}`,
            description: item.title.title,
          }),
        onError: () =>
          toast({
            title: 'No se pudo cambiar de lista',
            description: item.title.title,
          }),
      },
    )
  }

  function onSetStatus(item: CatalogItem, status: WatchStatus) {
    mutations.setStatus.mutate(
      { titleId: item.title.id, status },
      {
        onSuccess: () =>
          toast({
            title:
              status === 'watched'
                ? 'Marcado como visto'
                : 'Marcado como viendo',
            description: `${item.title.title} sale de la lista; su nota y reseña se conservan.`,
          }),
        onError: () =>
          toast({
            title: 'No se pudo actualizar el estado',
            description: item.title.title,
          }),
      },
    )
  }

  const totalPending = WATCHLIST_SCOPES.reduce(
    (sum, scope) => sum + pendingInScope(items, scope).length,
    0,
  )

  if (totalPending === 0) {
    return (
      <Card className="flex flex-col items-center gap-2 bg-muted/40 p-8 text-center">
        <p className="text-sm font-medium">No hay nada por ver todavía</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Busca una película o serie y elige si va a «Para el hogar» o a «Solo
          para mí». Cada título nuevo entra al final de su lista.
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link to="/app/search" search={{ q: '' }}>
              Buscar títulos
              <ArrowRightIcon />
            </Link>
          </Button>
          {items.length > 0 ? (
            <Button asChild variant="outline">
              <Link
                to="/app/catalog"
                search={catalogSearch({ view: 'recent' })}
              >
                Ver recientes
              </Link>
            </Button>
          ) : null}
        </div>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-8">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {scopes.map((scope) => {
        const full = pendingInScope(items, scope)
        const visible = pendingInScope(visibleItems, scope)
        const fullIds = idsOf(full)
        const visibleIds = idsOf(visible)
        const saving = reorderMutation(scope).isPending
        if (narrowed && visible.length === 0) return null
        return (
          <section
            key={scope}
            className="flex flex-col gap-3"
            aria-labelledby={`queue-${scope}`}
          >
            <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h2 id={`queue-${scope}`} className="text-base font-semibold">
                {watchlistScopeLabel(scope)}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {narrowed
                    ? `${visible.length} de ${full.length}`
                    : watchlistCountLabel(full.length)}
                </span>
              </h2>
              <p className="text-xs text-muted-foreground">
                {saving ? 'Guardando orden…' : scopeHints[scope]}
              </p>
            </header>
            {full.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                Vacía. Desde «Recientes» o la búsqueda, usa «Añadir a{' '}
                {watchlistScopeLabel(scope)}».
              </p>
            ) : (
              <ReorderBoard
                items={visible}
                scope={scope}
                disabled={saving}
                onMove={(from, to) => onDrag(scope, from, to)}
                renderMenu={(item) => (
                  <QueueActionsMenu
                    item={item}
                    scope={scope}
                    disabled={saving}
                    available={availableQueueMoves(
                      fullIds,
                      visibleIds,
                      item.title.id,
                    )}
                    onMove={(move) => onMove(scope, item.title.id, move)}
                    onSendTo={(target) => onSendTo(item, target)}
                    onSetStatus={(status) => onSetStatus(item, status)}
                  />
                )}
              />
            )}
          </section>
        )
      })}
    </div>
  )
}
