import type { ReactNode } from 'react'
import { GripVerticalIcon } from 'lucide-react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { TitleCard, type CatalogItem } from '@/components/catalog'
import { ListCardMeta } from '@/components/list-card-meta'
import { positionForScope } from '@/lib/catalog-order'
import type { WatchlistScope } from '@/lib/watchlist'
import { cn } from '@/lib/utils'

/**
 * Sortable grid of one pending queue. `items` is the visible subset in queue
 * order and `onMove(from, to)` receives indexes inside that subset; the caller
 * resolves the full queue order and submits only that queue, because the
 * household and personal queues are separate lists.
 *
 * Each card carries two small controls over the poster: a drag handle (mouse,
 * touch, or keyboard: focus it, Space to lift, arrows to move, Space to drop)
 * and the context menu from `renderMenu`, which holds the explicit moves
 * (principio, subir, bajar, final) and everything else.
 */
export function ReorderBoard({
  items,
  onMove,
  scope,
  renderMenu,
  disabled,
}: {
  items: CatalogItem[]
  onMove: (from: number, to: number) => void
  /** Which queue's position each card should display. */
  scope: WatchlistScope
  renderMenu: (item: CatalogItem, index: number) => ReactNode
  /** Blocks dragging while a reorder of this queue is being saved. */
  disabled?: boolean
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const from = items.findIndex((item) => item.title.id === active.id)
    const to = items.findIndex((item) => item.title.id === over.id)
    if (from === -1 || to === -1) return
    onMove(from, to)
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
      accessibility={{
        screenReaderInstructions: {
          draggable:
            'Pulsa espacio para levantar el título, usa las flechas para moverlo y espacio de nuevo para soltarlo. Escape cancela.',
        },
      }}
    >
      <SortableContext
        items={items.map((item) => item.title.id)}
        strategy={rectSortingStrategy}
        disabled={disabled}
      >
        <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {items.map((item, index) => (
            <SortableCard
              key={item.title.id}
              item={item}
              scope={scope}
              featured={index === 0 && positionForScope(item, scope) === 1}
              menu={renderMenu(item, index)}
            />
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  )
}

function SortableCard({
  item,
  scope,
  featured,
  menu,
}: {
  item: CatalogItem
  scope: WatchlistScope
  /** Highlights #1, «lo próximo por ver». */
  featured?: boolean
  menu: ReactNode
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.title.id })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  }

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        'list-none rounded-lg',
        isDragging && 'z-10 opacity-90 shadow-lg',
        featured && 'ring-1 ring-favorite/50',
      )}
    >
      <TitleCard
        item={item}
        position={positionForScope(item, scope)}
        meta={<ListCardMeta item={item} scope={scope} />}
        menu={
          <div className="flex items-center gap-1">
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              aria-label={`Reordenar ${item.title.title}`}
              className="flex size-8 cursor-grab touch-none items-center justify-center rounded-md border border-border bg-background/80 text-muted-foreground backdrop-blur-sm transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
            >
              <GripVerticalIcon className="size-4" />
            </button>
            {menu}
          </div>
        }
      />
    </li>
  )
}
