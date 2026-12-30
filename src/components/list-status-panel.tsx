import { ListPlusIcon, XIcon } from 'lucide-react'
import { StatusPicker } from '@/components/catalog'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import type { CatalogItem, WatchStatus } from '@/lib/catalog'
import {
  formatShortDate,
  isoToDateInputValue,
  toDateInputValue,
} from '@/lib/format'
import { describeListError, statusToastTitle } from '@/lib/list-messages'
import {
  useCatalogMutations,
  useHouseholdContext,
  useListScopes,
} from '@/lib/queries'
import { toast } from '@/lib/toast'
import {
  isPendingInScope,
  listStatusOf,
  queueSendOptions,
  watchlistScopeLabel,
} from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'

const statusWord: Record<WatchStatus, string> = {
  watchlist: 'pendiente',
  watching: 'viendo',
  watched: 'visto',
}

/**
 * The viewer's place in each list for one title: position, their own status
 * (with the date it was finished), the partner's status in Hogar, and the
 * actions to add, re-add or take it out. Each list is independent: changing one
 * never touches the other, nor the partner's status.
 */
export function ListStatusPanel({ item }: { item: CatalogItem }) {
  const scopes = useListScopes(useAuth().user)
  return (
    <div className="flex flex-col divide-y divide-border">
      {scopes.map((scope) => (
        <ListRow key={scope} item={item} scope={scope} />
      ))}
    </div>
  )
}

function ListRow({
  item,
  scope,
}: {
  item: CatalogItem
  scope: WatchlistScope
}) {
  const auth = useAuth()
  const mutations = useCatalogMutations(auth.user)
  const household = useHouseholdContext(auth.user)

  const titleId = item.title.id
  const name = watchlistScopeLabel(scope)
  const inList = isPendingInScope(item, scope)
  const own = scope === 'shared' ? item.ownShared : item.ownPersonal
  const status = listStatusOf(item, scope)
  const position =
    scope === 'shared' ? item.sharedPosition : item.personalPosition
  const sendOption = queueSendOptions(item).find((o) => o.scope === scope)
  const busy =
    mutations.setStatus.isPending ||
    mutations.removeFromList.isPending ||
    mutations.queue.isPending

  const partnerName = household.secondMember?.display_name ?? 'Tu pareja'
  const partner = scope === 'shared' ? item.partnerShared : null

  function fail(title: string) {
    return (error: unknown) =>
      toast({
        title,
        description: describeListError(error, item.title.title),
        variant: 'destructive',
      })
  }

  function changeStatus(next: WatchStatus, completedOn?: string) {
    mutations.setStatus.mutate(
      { titleId, scope, status: next, completedOn },
      {
        onSuccess: () =>
          toast({
            title: completedOn
              ? `Fecha guardada: ${formatShortDate(`${completedOn}T12:00:00`)}`
              : statusToastTitle(item, scope, next),
            description: item.title.title,
          }),
        onError: fail('No se pudo actualizar el estado'),
      },
    )
  }

  function add() {
    mutations.queue.mutate(
      { titleId, scope },
      {
        onSuccess: () =>
          toast({
            title: `Añadido al final de ${name}`,
            description: item.title.title,
          }),
        onError: fail(`No se pudo añadir a ${name}`),
      },
    )
  }

  function remove() {
    mutations.removeFromList.mutate(
      { titleId, scope },
      {
        onSuccess: () =>
          toast({
            title: `Quitado de ${name}`,
            description: item.title.title,
            duration: 6000,
            action: {
              label: 'Deshacer',
              onClick: () => mutations.queue.mutate({ titleId, scope }),
            },
          }),
        onError: fail(`No se pudo quitar de ${name}`),
      },
    )
  }

  // Shown while the title is in the list, and also once the viewer finished it
  // here (a finished title has left Para mí, but its date still matters).
  const showStatus = inList || own != null
  const today = toDateInputValue(new Date())

  return (
    <section
      aria-label={name}
      className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {name}
          {inList && position != null ? (
            <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
              #{position}
            </span>
          ) : null}
        </h3>
        {!inList ? (
          <span className="text-xs text-muted-foreground">
            {own?.status === 'watched' ? 'Terminado' : 'No está en la lista'}
          </span>
        ) : null}
      </div>

      {showStatus ? (
        <StatusPicker
          status={status}
          disabled={busy}
          onChange={(next) => {
            if (next !== status) changeStatus(next)
          }}
        />
      ) : null}

      {own?.status === 'watched' ? (
        <label className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {own.completedAt
            ? `Visto el ${formatShortDate(own.completedAt)}`
            : 'Visto'}
          <input
            type="date"
            className="rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
            aria-label={`Fecha en que lo terminaste (${name})`}
            max={today}
            min="1900-01-01"
            disabled={busy}
            value={own.completedAt ? isoToDateInputValue(own.completedAt) : ''}
            onChange={(event) => {
              const value = event.target.value
              if (value && value <= today) changeStatus('watched', value)
            }}
          />
        </label>
      ) : own?.completedAt ? (
        <p className="text-xs text-muted-foreground">
          Última vez terminado el {formatShortDate(own.completedAt)}
        </p>
      ) : null}

      {scope === 'shared' && household.secondMember ? (
        <p className="text-xs text-muted-foreground">
          {partnerName}:{' '}
          {partner
            ? partner.status === 'watched' && partner.completedAt
              ? `visto el ${formatShortDate(partner.completedAt)}`
              : statusWord[partner.status]
            : inList
              ? 'pendiente'
              : 'no lo tiene en Hogar'}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {sendOption ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={add}
          >
            <ListPlusIcon />
            {sendOption.label}
          </Button>
        ) : null}
        {inList ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-muted-foreground"
            disabled={busy}
            onClick={remove}
          >
            <XIcon />
            Quitar de {name}
          </Button>
        ) : null}
      </div>
    </section>
  )
}
