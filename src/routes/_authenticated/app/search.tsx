import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { SearchIcon, XIcon } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Recommendations } from '@/components/recommendations'
import { Skeleton } from '@/components/ui/skeleton'
import {
  LocalSearchResults,
  TmdbSearchResults,
} from '@/components/search-results'
import { useAuth } from '@/lib/auth'
import { useCatalog, useListScopes, useMyProfile } from '@/lib/queries'
import type { SearchMediaType } from '@/lib/tmdb/search'
import { cn } from '@/lib/utils'

const mediaTypes: Array<{ value: SearchMediaType; label: string }> = [
  { value: 'all', label: 'Todo' },
  { value: 'movie', label: 'Películas' },
  { value: 'tv', label: 'Series' },
]

export const Route = createFileRoute('/_authenticated/app/search')({
  // `type` is optional so existing links (`{ q }`) keep working; absent = all.
  validateSearch: (
    search: Record<string, unknown>,
  ): { q: string; type?: 'movie' | 'tv'; page?: number } => ({
    q: typeof search.q === 'string' ? search.q : '',
    type:
      search.type === 'movie' || search.type === 'tv' ? search.type : undefined,
    // Kept in the URL to come back to the same page of results.
    page:
      Number.isInteger(search.page) && Number(search.page) > 1
        ? Number(search.page)
        : undefined,
  }),
  component: SearchPage,
})

/** Wait this long after the last keystroke before asking TMDB. */
const TMDB_DEBOUNCE_MS = 350

function SearchPage() {
  const params = Route.useSearch()
  const mediaType: SearchMediaType = params.type ?? 'all'
  const navigate = useNavigate()
  const auth = useAuth()
  const catalogQuery = useCatalog(auth.user)
  const profileQuery = useMyProfile(auth.user)
  const scopes = useListScopes(auth.user)

  const [prevQ, setPrevQ] = useState(params.q)
  const [input, setInput] = useState(params.q)
  const [debounced, setDebounced] = useState(params.q)

  // Back/forward or a link from the catalog changed the URL: follow it.
  if (params.q !== prevQ) {
    setPrevQ(params.q)
    setInput(params.q)
    setDebounced(params.q)
  }

  // TMDB is only asked once typing pauses. The local catalog is matched on
  // every keystroke instead: it is in memory and costs no request.
  useEffect(() => {
    if (input.trim() === debounced.trim()) return
    const timeout = setTimeout(() => {
      setDebounced(input)
      void navigate({
        to: '/app/search',
        search: { q: input.trim(), type: params.type },
        replace: true,
      })
    }, TMDB_DEBOUNCE_MS)
    return () => clearTimeout(timeout)
  }, [input, debounced, navigate, params.type])

  function setType(type: SearchMediaType) {
    void navigate({
      to: '/app/search',
      search: { q: input.trim(), type: type === 'all' ? undefined : type },
      replace: true,
    })
  }

  const items = catalogQuery.data ?? []

  return (
    <div className="flex flex-1 flex-col gap-5">
      <h1 className="sr-only">Buscar películas y series</h1>
      <form
        role="search"
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          setDebounced(input)
          void navigate({
            to: '/app/search',
            search: { q: input.trim(), type: params.type },
            replace: true,
          })
        }}
      >
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Película o serie, en español o en su idioma original…"
            className="pr-8 pl-8"
            aria-label="Buscar películas y series"
            autoFocus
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
        <div className="flex gap-1" role="group" aria-label="Tipo">
          {mediaTypes.map((option) => {
            const active = mediaType === option.value
            return (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={active ? 'default' : 'ghost'}
                aria-pressed={active}
                className={cn(!active && 'text-muted-foreground')}
                onClick={() => setType(option.value)}
              >
                {option.label}
              </Button>
            )
          })}
        </div>
      </form>

      {!input.trim() ? (
        <>
          <p className="text-sm text-muted-foreground">
            Busca un título o toca cualquier póster para ver su sinopsis, el
            tráiler y el reparto.
          </p>
          {catalogQuery.data && !profileQuery.isLoading ? (
            <Recommendations
              items={items}
              scopes={scopes}
              mediaType={mediaType === 'tv' ? 'tv' : 'movie'}
              onMediaTypeChange={setType}
            />
          ) : catalogQuery.isError ? null : (
            <Skeleton className="h-64 w-full rounded-lg" />
          )}
        </>
      ) : (
        <>
          <LocalSearchResults
            items={items}
            scopes={scopes}
            query={input}
            mediaType={mediaType}
          />
          <TmdbSearchResults
            items={items}
            scopes={scopes}
            query={debounced}
            typing={input.trim() !== debounced.trim()}
            mediaType={mediaType}
            page={params.page ?? 1}
            onPageChange={(page) =>
              void navigate({
                to: '/app/search',
                search: { ...params, page },
                replace: true,
              })
            }
          />
        </>
      )}
    </div>
  )
}
