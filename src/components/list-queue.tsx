import { memo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { SearchIcon } from 'lucide-react'
import { ReorderBoard } from '@/components/catalog-board'
import { QueueActionsMenu } from '@/components/title-actions'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useAuth } from '@/lib/auth'
import type { CatalogItem, WatchScope, WatchStatus } from '@/lib/catalog'
import { catalogSearch, filterCatalog } from '@/lib/catalog-filter'
import {
  availableQueueMoves,
  planQueueMove,
  reorderWithSubset,
} from '@/lib/catalog-order'
import type { QueueMove } from '@/lib/catalog-order'
import { listName } from '@/lib/lists'
import type { ListTypeFilter } from '@/lib/lists'
import { useCatalogMutations } from '@/lib/queries'
import { describeReorderError } from '@/lib/reorder-error'
import { toast } from '@/lib/toast'
import { describeListError, statusToastTitle } from '@/lib/list-messages'
import { listStatusOf, pendingInScope } from '@/lib/watchlist'

/**
 * One list (Hogar or Para mí) in its own priority order (#1 = next).
 *
 * The text and type filters only hide cards; they never change the order.
 * Every move submits the list's full order (see `planQueueMove`), and while the
 * list is being saved its controls are disabled, so two reorders of the same
 * list can never race each other.
 *
 * Memoized (hence the plain props): typing in the filter re-renders the page
 * on every letter, and the cards only have to follow the deferred `query`.
 */
export const ListQueue = memo(function ListQueue({
  scope,
  items,
  query,
  type,
}: {
  scope: WatchScope
  items: CatalogItem[]
  query: string
  type: ListTypeFilter
}) {
  const auth = useAuth()
  const mutations = useCatalogMutations(auth.user)
  const [announcement, setAnnouncement] = useState('')

  const reorder =
    scope === 'shared' ? mutations.reorderShared : mutations.reorderPersonal
  const saving = reorder.isPending

  const full = pendingInScope(items, scope)
  const visible = pendingInScope(
    filterCatalog(items, catalogSearch({ query, type })),
    scope,
  )
  const fullIds = full.map((item) => item.title.id)
  const visibleIds = visible.map((item) => item.title.id)
  const narrowed = type !== 'all' || query.trim() !== ''

  function submitOrder(orderedIds: string[], movedId: string) {
    const movedTitle =
      items.find((item) => item.title.id === movedId)?.title.title ??
      'El título'
    reorder.mutate(orderedIds, {
      onSuccess: () =>
        setAnnouncement(
          `${movedTitle} ahora es #${orderedIds.indexOf(movedId) + 1} en ${listName(scope)}.`,
        ),
      onError: (error) =>
        toast({
          title: `No se pudo ordenar ${listName(scope)}`,
          description: describeReorderError(error),
        }),
    })
  }

  function onDrag(from: number, to: number) {
    submitOrder(
      reorderWithSubset(fullIds, visibleIds, from, to),
      visibleIds[from],
    )
  }

  function onMove(titleId: string, move: QueueMove) {
    const next = planQueueMove(fullIds, visibleIds, titleId, move)
    if (next) submitOrder(next, titleId)
  }

  function onSendTo(item: CatalogItem, target: WatchScope) {
    mutations.queue.mutate(
      { titleId: item.title.id, scope: target },
      {
        onSuccess: () =>
          toast({
            title: `Añadido al final de ${listName(target)}`,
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
    const previous = listStatusOf(item, scope) ?? 'watchlist'
    mutations.setStatus.mutate(
      { titleId: item.title.id, scope, status },
      {
        onSuccess: () =>
          toast({
            title: statusToastTitle(item, scope, status),
            description: item.title.title,
            duration: 6000,
            action: {
              label: 'Deshacer',
              onClick: () =>
                mutations.setStatus.mutate({
                  titleId: item.title.id,
                  scope,
                  status: previous,
                  // Undoing «Visto» forgets that completion instead of keeping
                  // it as history.
                  clearCompletion: status === 'watched',
                }),
            },
          }),
        onError: (error) =>
          toast({
            title: 'No se pudo actualizar el estado',
            description: describeListError(error, item.title.title),
            variant: 'destructive',
          }),
      },
    )
  }

  function onRemove(item: CatalogItem) {
    mutations.removeFromList.mutate(
      { titleId: item.title.id, scope },
      {
        onSuccess: () =>
          toast({
            title: `Quitado de ${listName(scope)}`,
            description: item.title.title,
            duration: 6000,
            action: {
              label: 'Deshacer',
              onClick: () =>
                mutations.queue.mutate({ titleId: item.title.id, scope }),
            },
          }),
        onError: (error) =>
          toast({
            title: `No se pudo quitar de ${listName(scope)}`,
            description: describeListError(error, item.title.title),
            variant: 'destructive',
          }),
      },
    )
  }

  if (full.length === 0) {
    return <EmptyList scope={scope} />
  }

  if (narrowed && visible.length === 0) {
    return (
      <Card className="flex flex-col items-center gap-2 bg-muted/40 p-8 text-center">
        <p className="text-sm font-medium">
          {query.trim()
            ? `Nada en ${listName(scope)} coincide con «${query.trim()}»`
            : 'Ningún título de este tipo en la lista'}
        </p>
        {query.trim() ? (
          <Button asChild variant="outline" size="sm">
            <Link to="/app/search" search={{ q: query.trim() }}>
              <SearchIcon />
              Buscar en TMDB
            </Link>
          </Button>
        ) : null}
      </Card>
    )
  }

  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <ReorderBoard
        items={visible}
        scope={scope}
        disabled={saving}
        onMove={onDrag}
        renderMenu={(item) => (
          <QueueActionsMenu
            item={item}
            scope={scope}
            disabled={saving}
            available={() =>
              availableQueueMoves(fullIds, visibleIds, item.title.id)
            }
            onMove={(move) => onMove(item.title.id, move)}
            onSendTo={(target) => onSendTo(item, target)}
            onSetStatus={(status) => onSetStatus(item, status)}
            onRemove={() => onRemove(item)}
          />
        )}
      />
    </>
  )
})

function EmptyList({ scope }: { scope: WatchScope }) {
  return (
    <Card className="flex flex-col items-center gap-2 bg-muted/40 p-8 text-center">
      <p className="text-sm font-medium">{listName(scope)} está vacía</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        {scope === 'shared'
          ? 'Añade películas y series para ver juntos. Cada título nuevo entra al final de la lista.'
          : 'Lo que quieras ver por tu cuenta. Tu pareja no ve esta lista.'}
      </p>
      <Button asChild className="mt-2">
        <Link to="/app/search" search={{ q: '' }}>
          <SearchIcon />
          Buscar títulos
        </Link>
      </Button>
    </Card>
  )
}
