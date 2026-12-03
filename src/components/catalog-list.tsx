import { Link } from '@tanstack/react-router'
import { ArrowRightIcon } from 'lucide-react'
import { TitleCard } from '@/components/catalog'
import { RecentAdditions } from '@/components/recent-additions'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { CatalogItem } from '@/lib/catalog'
import {
  countLabelOf,
  filterCatalog,
  hasActiveFilters,
  rankByQuery,
  type CatalogFilters,
} from '@/lib/catalog-filter'
import { sortByAddedAt } from '@/lib/recent'

/** «Recientes» and «Biblioteca»: filtered lists with their own ordering. */
export function CatalogList({
  items,
  filters,
  onReset,
}: {
  items: CatalogItem[]
  filters: CatalogFilters
  onReset: () => void
}) {
  const filtered = filterCatalog(items, filters)
  const query = filters.query.trim()

  if (filtered.length === 0) {
    return (
      <CatalogEmptyState
        catalogEmpty={items.length === 0}
        query={query}
        hasFilters={hasActiveFilters(filters)}
        onReset={onReset}
      />
    )
  }

  return (
    <>
      <span className="text-xs text-muted-foreground" role="status">
        {countLabelOf(filtered, filters)}
      </span>
      {filters.view === 'recent' ? (
        <RecentAdditions items={filtered} />
      ) : (
        // Library: newest incorporation first; while searching, best match
        // first (ties keep the date order).
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {rankByQuery(sortByAddedAt(filtered), query).map((item) => (
            <li key={item.title.id} className="list-none">
              <TitleCard item={item} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function CatalogEmptyState({
  catalogEmpty,
  query,
  hasFilters,
  onReset,
}: {
  catalogEmpty: boolean
  query: string
  hasFilters: boolean
  onReset: () => void
}) {
  return (
    <Card className="flex flex-col items-center gap-2 bg-muted/40 p-8 text-center">
      <p className="text-sm font-medium">
        {catalogEmpty
          ? 'Tu catálogo está vacío'
          : query
            ? `Nada en tu catálogo coincide con «${query}»`
            : 'Ningún título coincide con estos filtros'}
      </p>
      <p className="max-w-sm text-sm text-muted-foreground">
        {catalogEmpty
          ? 'Busca una película o serie y añádela a «Para el hogar» o a «Solo para mí».'
          : query
            ? 'Quizá todavía no lo habéis añadido. Puedes buscarlo en TMDB.'
            : 'Prueba a quitar algún filtro.'}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {catalogEmpty || query ? (
          <Button asChild>
            <Link to="/app/search" search={{ q: query }}>
              {query ? `Buscar «${query}» en TMDB` : 'Ir a Búsqueda'}
              <ArrowRightIcon />
            </Link>
          </Button>
        ) : null}
        {!catalogEmpty && hasFilters ? (
          <Button variant="outline" onClick={onReset}>
            Limpiar filtros
          </Button>
        ) : null}
      </div>
    </Card>
  )
}
