import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { CatalogFilters as CatalogFiltersBar } from '@/components/catalog-filters'
import { CatalogList } from '@/components/catalog-list'
import { CatalogQueues } from '@/components/catalog-queues'
import { useAuth } from '@/lib/auth'
import { useCatalog, useHouseholdContext } from '@/lib/queries'
import {
  catalogSearch,
  parseCatalogSearch,
  type CatalogFilters,
  type CatalogView,
} from '@/lib/catalog-filter'
import { useCatalogRealtime } from '@/lib/use-catalog-realtime'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_authenticated/app/catalog')({
  validateSearch: parseCatalogSearch,
  component: CatalogPage,
})

const viewTabs: Array<{ value: CatalogView; label: string }> = [
  { value: 'queue', label: 'Por ver' },
  { value: 'recent', label: 'Recientes' },
  { value: 'library', label: 'Biblioteca' },
]

const SEARCH_DEBOUNCE_MS = 250

function CatalogPage() {
  const auth = useAuth()
  const navigate = useNavigate()
  const catalogQuery = useCatalog(auth.user)
  useCatalogRealtime(auth.user)
  const { household, secondMember } = useHouseholdContext(auth.user)
  const filters = Route.useSearch()

  const items = catalogQuery.data ?? []

  // The search box is local state, mirrored to the URL after a short pause so
  // typing stays instant and the query survives reloads, back/forward and
  // switching between views. Matching runs in memory: no request per key.
  const [prevQuery, setPrevQuery] = useState(filters.query)
  const [input, setInput] = useState(filters.query)
  if (filters.query !== prevQuery) {
    setPrevQuery(filters.query)
    setInput(filters.query)
  }

  useEffect(() => {
    if (input.trim() === filters.query.trim()) return
    const timeout = setTimeout(() => {
      void navigate({
        to: '/app/catalog',
        search: { ...filters, query: input.trim() },
        replace: true,
      })
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timeout)
  }, [input, filters, navigate])

  function setFilters(next: Partial<CatalogFilters>) {
    void navigate({
      to: '/app/catalog',
      search: { ...filters, ...next, query: input.trim() },
    })
  }

  // Apply the typed text immediately, without waiting for the URL round trip.
  const effective: CatalogFilters = { ...filters, query: input }

  return (
    <div className="flex flex-1 flex-col gap-4">
      <h1 className="sr-only">Catálogo</h1>

      <nav
        aria-label="Vistas del catálogo"
        className="flex gap-1 self-start rounded-lg bg-muted p-1"
      >
        {viewTabs.map((tab) => {
          const active = filters.view === tab.value
          return (
            <Link
              key={tab.value}
              to="/app/catalog"
              search={{ ...filters, view: tab.value, query: input.trim() }}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                active
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
            </Link>
          )
        })}
      </nav>

      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault()
          setFilters({ query: input.trim() })
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Buscar en tu catálogo…"
            className="pl-8"
            aria-label="Buscar en tu catálogo"
          />
          {input ? (
            <button
              type="button"
              aria-label="Limpiar búsqueda"
              onClick={() => setInput('')}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted"
            >
              <XIcon className="size-4" />
            </button>
          ) : null}
        </div>
        <Button asChild variant="outline" className="shrink-0">
          <Link to="/app/search" search={{ q: input.trim() }}>
            <PlusIcon />
            Añadir
          </Link>
        </Button>
      </form>

      <CatalogFiltersBar filters={effective} onFiltersChange={setFilters} />

      {!household ? null : !secondMember ? (
        <Card className="bg-muted/40 p-4">
          <p className="text-sm text-muted-foreground">
            Tu pareja todavía no se unió al hogar. Consíguela en la pestaña{' '}
            <Link to="/app/hogar" className="font-medium text-primary">
              Hogar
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
            No se pudo cargar tu catálogo.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void catalogQuery.refetch()}
          >
            Reintentar
          </Button>
        </Card>
      ) : filters.view === 'queue' ? (
        <CatalogQueues items={items} filters={effective} />
      ) : (
        <CatalogList
          items={items}
          filters={effective}
          onReset={() =>
            void navigate({
              to: '/app/catalog',
              search: catalogSearch({ view: filters.view }),
            })
          }
        />
      )}
    </div>
  )
}
