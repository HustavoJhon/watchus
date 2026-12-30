import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { LogOutIcon, UserRoundIcon, UsersIcon } from 'lucide-react'
import { HeaderNav, HeaderSearch } from '@/components/app-nav'
import { UserAvatar } from '@/components/user-avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAuth, signOut, ensureAuthLoaded } from '@/lib/auth'
import { useMyProfile } from '@/lib/queries'

export const Route = createFileRoute('/_authenticated')({
  beforeLoad: async () => {
    const auth = await ensureAuthLoaded()
    if (auth.status !== 'authenticated') {
      throw redirect({ to: '/login' })
    }
  },
  component: AuthenticatedLayout,
})

function RedirectWhenUnauthenticated() {
  const auth = useAuth()
  const navigate = useNavigate()
  useEffect(() => {
    if (auth.status !== 'authenticated') {
      navigate({ to: '/login' })
    }
  }, [auth.status, navigate])
  return null
}

function AuthenticatedLayout() {
  const auth = useAuth()
  const profileQuery = useMyProfile(auth.user)
  const profile = profileQuery.data ?? null

  return (
    <div className="flex min-h-svh flex-col">
      <RedirectWhenUnauthenticated />
      <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:px-6 lg:gap-6">
          <Link
            to="/app"
            aria-label="WatchUs, ir a Inicio"
            className="flex shrink-0 items-center gap-2 text-lg font-semibold tracking-tight"
          >
            <img src="/brand/watchus-mark.svg" alt="" className="size-8" />
            <span className="md:hidden lg:inline">WatchUs</span>
          </Link>
          <HeaderNav />
          <div className="ml-auto flex items-center gap-3">
            <HeaderSearch />
            {profile ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`Cuenta de ${profile.display_name}`}
                  className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <UserAvatar
                    id={profile.id}
                    name={profile.display_name}
                    className="size-9"
                  />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel>
                    <span className="block truncate">
                      {profile.display_name}
                    </span>
                    <span className="block truncate text-xs font-normal text-muted-foreground">
                      {auth.user?.email}
                    </span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to="/app/perfil">
                      <UserRoundIcon />
                      Perfil y estadísticas
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link
                      to={profile.household_id ? '/app/hogar' : '/onboarding'}
                    >
                      <UsersIcon />
                      {profile.household_id
                        ? 'Pareja e invitación'
                        : 'Crear o unirme a un hogar'}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => void signOut()}
                  >
                    <LogOutIcon />
                    Cerrar sesión
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>
      </header>
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>
    </div>
  )
}
