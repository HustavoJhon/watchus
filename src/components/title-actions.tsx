import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowDownIcon,
  ArrowDownToLineIcon,
  ArrowUpIcon,
  ArrowUpToLineIcon,
  CheckIcon,
  EllipsisIcon,
  InfoIcon,
  ListPlusIcon,
  PlayIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { CatalogItem, WatchStatus } from '@/lib/catalog'
import type { QueueMove } from '@/lib/catalog-order'
import { queueSendOptions, watchlistScopeLabel } from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'
import { cn } from '@/lib/utils'

/** Small round trigger used over posters: one control instead of a toolbar. */
function MenuTrigger({
  label,
  className,
}: {
  label: string
  className?: string
}) {
  return (
    <DropdownMenuTrigger asChild>
      <Button
        type="button"
        size="icon-sm"
        variant="outline"
        aria-label={label}
        className={cn('bg-background/80 backdrop-blur-sm', className)}
      >
        <EllipsisIcon />
      </Button>
    </DropdownMenuTrigger>
  )
}

function DetailItem({ item }: { item: CatalogItem }) {
  return (
    <DropdownMenuItem asChild>
      <Link
        to="/app/title/$titleId"
        params={{ titleId: item.title.id }}
        search={{
          tmdbId: item.title.tmdb_id,
          mediaType: item.title.media_type,
        }}
      >
        <InfoIcon />
        Ver detalle
      </Link>
    </DropdownMenuItem>
  )
}

const moveItems: Array<{ move: QueueMove; label: string; icon: ReactNode }> = [
  { move: 'top', label: 'Mover al principio', icon: <ArrowUpToLineIcon /> },
  { move: 'up', label: 'Subir una posición', icon: <ArrowUpIcon /> },
  { move: 'down', label: 'Bajar una posición', icon: <ArrowDownIcon /> },
  { move: 'bottom', label: 'Mover al final', icon: <ArrowDownToLineIcon /> },
]

/**
 * Context menu of a card inside a queue: position changes first (the reason
 * the queue exists), then moving it to the other queue, then progress. Moves
 * that would change nothing are disabled rather than hidden, so the menu keeps
 * its shape and the user sees why (#1 cannot go up).
 */
export function QueueActionsMenu({
  item,
  scope,
  available,
  disabled,
  onMove,
  onSendTo,
  onSetStatus,
}: {
  item: CatalogItem
  scope: WatchlistScope
  available: Record<QueueMove, boolean>
  disabled?: boolean
  onMove: (move: QueueMove) => void
  onSendTo: (scope: WatchlistScope) => void
  onSetStatus: (status: WatchStatus) => void
}) {
  const sendOptions = queueSendOptions(item)
  // Progress only applies to the viewer's own pending row in this queue; a
  // title that only the partner queued is theirs to mark.
  const ownPendingHere =
    item.ownStatus === 'watchlist' && (item.ownScope ?? 'shared') === scope
  return (
    <DropdownMenu>
      <MenuTrigger label={`Acciones para ${item.title.title}`} />
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-xs text-muted-foreground">
          {watchlistScopeLabel(scope)}
        </DropdownMenuLabel>
        {moveItems.map(({ move, label, icon }) => (
          <DropdownMenuItem
            key={move}
            disabled={disabled || !available[move]}
            onSelect={() => onMove(move)}
          >
            {icon}
            {label}
          </DropdownMenuItem>
        ))}
        {sendOptions.length > 0 ? <DropdownMenuSeparator /> : null}
        {sendOptions.map((option) => (
          <DropdownMenuItem
            key={option.scope}
            disabled={disabled}
            onSelect={() => onSendTo(option.scope)}
          >
            <ListPlusIcon />
            {option.label}
          </DropdownMenuItem>
        ))}
        {ownPendingHere ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={disabled}
              onSelect={() => onSetStatus('watching')}
            >
              <PlayIcon />
              Empezar a ver
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={disabled}
              onSelect={() => onSetStatus('watched')}
            >
              <CheckIcon />
              Marcar como visto
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuSeparator />
        <DetailItem item={item} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Context menu for a title outside the queue view (recent additions, library):
 * send it to a queue, or open its detail. Queues it is already in are not
 * offered; `queueSendOptions` words each action after what it will change.
 */
export function SendToQueueMenu({
  item,
  disabled,
  onSendTo,
}: {
  item: CatalogItem
  disabled?: boolean
  onSendTo: (scope: WatchlistScope) => void
}) {
  const options = queueSendOptions(item)
  return (
    <DropdownMenu>
      <MenuTrigger label={`Acciones para ${item.title.title}`} />
      <DropdownMenuContent align="end" className="w-56">
        {options.map((option) => (
          <DropdownMenuItem
            key={option.scope}
            disabled={disabled}
            onSelect={() => onSendTo(option.scope)}
          >
            <ListPlusIcon />
            {option.label}
          </DropdownMenuItem>
        ))}
        {options.length > 0 ? <DropdownMenuSeparator /> : null}
        <DetailItem item={item} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
