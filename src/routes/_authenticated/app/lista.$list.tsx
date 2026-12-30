import {
  createFileRoute,
  Link,
  notFound,
  useNavigate,
} from '@tanstack/react-router'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { FinishedList } from '@/components/finished-list'
import { ListQueue } from '@/components/list-queue'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth'
import type { CatalogItem } from '@/lib/catalog'
import {
  isListSlug,
  listName,
  parseListSearch,
  scopeOfList,
  type ListTypeFilter,
} from '@/lib/lists'
import { useCatalog, useHouseholdContext } from '@/lib/queries'
import { useCatalogRealtime } from '@/lib/use-catalog-realtime'
import { cn } from '@/lib/utils'
import { pendingInScope } from '@/lib/watchlist'

export const Route = createFileRoute('/_authenticated/app/lista/$list')({
  params: {
    parse: (raw) => {
      if (!isListSlug(raw.list)) throw notFound()
      return { list: raw.list }
    },
    stringify: (params) => ({ list: params.list }),
  },
  validateSearch: parseListSearch,
  component: ListPage,
})

const typeOptions: Array<{ value: ListTypeFilter; label: string }> = [
  { value: 'all', label: 'Todo' },
  { value: 'movie', label: 'Películas' },
  { value: 'tv', label: 'Series' },
]

const hints = {
  shared: 'Lo que vais a ver juntos. Los dos veis y ordenáis esta lista.',
  personal: 'Solo tú ves esta lista.',
} as const

const SEARCH_DEBOUNCE_MS = 250

const NO_ITEMS: CatalogItem[] = []

function ListPage() {
  const { list } = Route.useParams()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const auth = useAuth()
  const catalogQuery = useCatalog(auth.user)
  useCatalogRealtime(auth.user)
  const { profile, household, secondMember } = useHouseholdContext(auth.user)

  const scope = scopeOfList(list)
  const items = catalogQuery.data ?? NO_ITEMS
  const count = useMemo(
    () => pendingInScope(items, scope).length,
    [items, scope],
  )

  // The text box is local state mirrored to the URL after a short pause: typing
  // stays instant and the filter survives reloads and back/forward.
  const [prev, setPrev] = useState({ list, q: search.q })
  const [input, setInput] = useState(search.q)
  if (prev.list !== list || prev.q !== search.q) {
    setPrev({ list, q: search.q })
    setInput(search.q)
  }
  // The box shows each letter at once; the cards follow in a render that the
  // next letter can interrupt.
  const filter = useDeferredValue(input)

  useEffect(() => {
    if (input.trim() === search.q.trim()) return
    const timeout = setTimeout(() => {
      void navigate({
        to: '/app/lista/$list',
        params: { list },
        search: { ...search, q: input.trim() },
        replace: true,
      })
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timeout)
  }, [input, search, list, navigate])

  // Only reachable by an old link: without a household there is no Hogar.
  if (scope === 'shared' && profile && !profile.household_id) {
    return (
      <Card className="flex flex-col items-center gap-2 bg-muted/40 p-8 text-center">
        <h1 className="text-sm font-medium">Todavía no tienes un hogar</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          Crea uno, o únete al de tu pareja, para compartir una lista de lo que
          vais a ver juntos.
        </p>
        <Button asChild className="mt-2">
          <Link to="/onboarding">Crear o unirme a un hogar</Link>
        </Button>
      </Card>
    )
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {listName(scope)}
          </h1>
          <p className="text-sm text-muted-foreground">
            {catalogQuery.isLoading
              ? 'Cargando…'
              : `${count} ${count === 1 ? 'título' : 'títulos'} · ${hints[scope]}`}
          </p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link to="/app/search" search={{ q: '' }}>
            <PlusIcon />
            Añadir
          </Link>
        </Button>
      </header>

      {count > 0 || search.q || search.type !== 'all' ? (
        <div className="flex flex-wrap items-center gap-2">
          <div role="search" className="relative min-w-48 flex-1">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={`Filtrar ${listName(scope)}…`}
              className="pr-8 pl-8"
              aria-label={`Filtrar ${listName(scope)}`}
            />
            {input ? (
              <button
                type="button"
                aria-label="Limpiar filtro"
                onClick={() => setInput('')}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted"
              >
                <XIcon className="size-4" />
              </button>
            ) : null}
          </div>
          <div
            className="flex gap-1 rounded-lg bg-muted p-1"
            role="group"
            aria-label="Tipo"
          >
            {typeOptions.map((option) => {
              const active = search.type === option.value
              return (
                <Link
                  key={option.value}
                  to="/app/lista/$list"
                  params={{ list }}
                  search={{ q: input.trim(), type: option.value }}
                  replace
                  aria-pressed={active}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {option.label}
                </Link>
              )
            })}
          </div>
        </div>
      ) : null}

      {scope === 'shared' && household && !secondMember ? (
        <Card className="bg-muted/40 p-4">
          <p className="text-sm text-muted-foreground">
            Tu pareja todavía no se unió al hogar.{' '}
            <Link to="/app/hogar" className="font-medium text-primary">
              Comparte el código de invitación
            </Link>
            .
          </p>
        </Card>
      ) : null}

      {catalogQuery.isLoading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {Array.from({ length: 10 }).map((_, index) => (
            <Skeleton key={index} className="aspect-[2/3] rounded-lg" />
          ))}
        </div>
      ) : catalogQuery.isError ? (
        <Card className="flex flex-col items-start gap-2 bg-destructive/10 p-4">
          <p role="alert" className="text-sm text-destructive">
            No se pudo cargar {listName(scope)}.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void catalogQuery.refetch()}
          >
            Reintentar
          </Button>
        </Card>
      ) : (
        <>
          <ListQueue
            key={scope}
            scope={scope}
            items={items}
            query={filter}
            type={search.type}
          />
          <FinishedList scope={scope} items={items} />
        </>
      )}
    </div>
  )
}
