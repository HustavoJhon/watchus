import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import {
  LayoutGridIcon,
  SearchIcon,
  SofaIcon,
  TvIcon,
  UserRoundIcon,
} from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useListScopes } from '@/lib/queries'
import { cn } from '@/lib/utils'

const home = {
  to: '/app',
  params: undefined,
  label: 'Inicio',
  icon: LayoutGridIcon,
  active: (pathname: string) => pathname === '/app',
}
const hogar = {
  to: '/app/lista/$list',
  params: { list: 'hogar' as const },
  label: 'Hogar',
  icon: SofaIcon,
  active: (pathname: string) => pathname.startsWith('/app/lista/hogar'),
}
const personal = {
  to: '/app/lista/$list',
  params: { list: 'para-mi' as const },
  label: 'Para mí',
  icon: UserRoundIcon,
  active: (pathname: string) => pathname.startsWith('/app/lista/para-mi'),
}
const search = {
  to: '/app/search',
  params: undefined,
  label: 'Buscar',
  icon: SearchIcon,
  active: (pathname: string) =>
    pathname.startsWith('/app/search') || pathname.startsWith('/app/info'),
}
const sites = {
  to: '/app/donde-ver',
  params: undefined,
  label: 'Dónde ver',
  icon: TvIcon,
  active: (pathname: string) => pathname.startsWith('/app/donde-ver'),
}

/** Hogar only shows up once the viewer has a household. */
function useHasHogar() {
  return useListScopes(useAuth().user).includes('shared')
}

/** Desktop navigation, inside the header. Search has its own box there. */
export function HeaderNav() {
  const { pathname } = useLocation()
  const tabs = [home, ...(useHasHogar() ? [hogar] : []), personal, sites]
  return (
    <nav
      aria-label="Navegación principal"
      className="hidden items-center gap-1 md:flex"
    >
      {tabs.map((tab) => {
        const active = tab.active(pathname)
        return (
          <Link
            key={tab.label}
            to={tab.to}
            params={tab.params}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'rounded-full px-3 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active
                ? 'bg-secondary text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}

/** Looks like a search box and opens Búsqueda; «/» does the same. */
export function HeaderSearch() {
  const navigate = useNavigate()
  const { pathname } = useLocation()

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) {
        return
      }
      const target = event.target as HTMLElement
      if (
        target.isContentEditable ||
        /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
      ) {
        return
      }
      event.preventDefault()
      void navigate({ to: '/app/search', search: { q: '' } })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navigate])

  // The page has its own box: two would be confusing.
  if (pathname.startsWith('/app/search')) return null
  return (
    <Link
      to="/app/search"
      search={{ q: '' }}
      className="hidden h-9 items-center gap-2 rounded-full border border-border bg-card px-3 text-sm text-muted-foreground transition-colors outline-none hover:border-ring hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:flex lg:w-60"
    >
      <SearchIcon className="size-4" />
      <span className="flex-1">Buscar títulos</span>
      <kbd
        aria-hidden
        className="hidden rounded border border-border px-1.5 text-xs lg:block"
      >
        /
      </kbd>
    </Link>
  )
}

/** Mobile navigation, fixed at the bottom. */
export function BottomNav() {
  const { pathname } = useLocation()
  const tabs = [
    home,
    ...(useHasHogar() ? [hogar] : []),
    search,
    personal,
    sites,
  ]
  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-0 bottom-0 z-40 grid auto-cols-fr grid-flow-col border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      {tabs.map((tab) => {
        const active = tab.active(pathname)
        return (
          <Link
            key={tab.label}
            to={tab.to}
            params={tab.params}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex flex-col items-center gap-1 pt-2 pb-1.5 text-[0.7rem] font-medium transition-colors',
              active ? 'text-foreground' : 'text-muted-foreground',
            )}
          >
            <span
              className={cn(
                'flex h-7 w-14 items-center justify-center rounded-full transition-colors',
                active && 'bg-primary text-primary-foreground',
              )}
            >
              <tab.icon className="size-5" />
            </span>
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
