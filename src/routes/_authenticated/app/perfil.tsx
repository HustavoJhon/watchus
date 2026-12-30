import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRightIcon, LogOutIcon } from 'lucide-react'
import { PasswordInput } from '@/components/auth/password-input'
import { TitleCard } from '@/components/catalog'
import { PosterRow } from '@/components/poster-row'
import { StatsOverview } from '@/components/stats-overview'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { UserAvatar } from '@/components/user-avatar'
import {
  errorMessage,
  signInWithEmail,
  sendPasswordResetEmail,
  signOut,
  updateUserPassword,
  useAuth,
} from '@/lib/auth'
import { formatShortDate } from '@/lib/format'
import {
  useAllReviews,
  useCatalog,
  useHouseholdContext,
  useUpdateDisplayName,
} from '@/lib/queries'
import { computeCatalogStats, computeUserStats } from '@/lib/stats'
import { toast } from '@/lib/toast'

export const Route = createFileRoute('/_authenticated/app/perfil')({
  component: ProfilePage,
})

const NAME_MAX = 40
const PASSWORD_MIN = 6

function ProfilePage() {
  const auth = useAuth()
  const { profile, household, members, secondMember } = useHouseholdContext(
    auth.user,
  )
  const catalogQuery = useCatalog(auth.user)
  const reviewsQuery = useAllReviews(auth.user)

  if (!profile) return <Skeleton className="h-96 w-full rounded-lg" />

  const items = catalogQuery.data ?? []
  const reviews = reviewsQuery.data ?? []
  const own = computeUserStats(items, reviews, profile.id, profile.display_name)
  const counts = computeCatalogStats(items)
  const favorites = items.filter((item) => item.ownFavorite)
  const figures: Array<[string, string]> = [
    ['Vistos', String(own.watched)],
    ['Viendo', String(counts.watching)],
    ['Pendientes', String(counts.watchlist)],
    [
      'Nota media',
      own.avgRating?.toLocaleString('es-ES', { minimumFractionDigits: 1 }) ??
        '—',
    ],
    ['Reseñas', String(own.reviews)],
  ]

  return (
    <div className="flex flex-1 flex-col gap-10">
      <header className="flex flex-wrap items-center gap-4 sm:gap-6">
        <UserAvatar
          id={profile.id}
          name={profile.display_name}
          className="size-20 text-2xl sm:size-24 sm:text-3xl"
        />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-3xl font-bold tracking-tight">
            {profile.display_name}
          </h1>
          <p className="truncate text-sm text-muted-foreground">
            {auth.user?.email}
          </p>
          <p className="text-sm text-muted-foreground">
            En WatchUs desde el {formatShortDate(profile.created_at)}
          </p>
        </div>
        <Button type="button" variant="outline" onClick={() => void signOut()}>
          <LogOutIcon />
          Cerrar sesión
        </Button>
      </header>

      {catalogQuery.isLoading ? (
        <Skeleton className="h-20 w-full rounded-lg" />
      ) : catalogQuery.isError ? (
        <p role="alert" className="text-sm text-destructive">
          No se pudieron cargar tus títulos.
        </p>
      ) : (
        <dl className="grid grid-cols-3 gap-y-5 rounded-xl bg-card p-5 sm:grid-cols-5">
          {figures.map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse">
              <dt className="text-xs text-muted-foreground sm:text-sm">
                {label}
              </dt>
              <dd className="text-2xl font-bold tabular-nums sm:text-3xl">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {favorites.length > 0 ? (
        <PosterRow title="Tus favoritos">
          {favorites.map((item) => (
            <TitleCard key={item.title.id} item={item} />
          ))}
        </PosterRow>
      ) : null}

      <section aria-labelledby="cuenta" className="flex flex-col gap-3">
        <h2 id="cuenta" className="text-lg font-semibold">
          Cuenta
        </h2>
        <div className="grid items-start gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-4">
            <NameCard key={profile.display_name} name={profile.display_name} />
            <Card>
              <CardHeader>
                <CardTitle>Hogar</CardTitle>
                <CardDescription>
                  {household
                    ? secondMember
                      ? `Compartes «${household.name}» con ${secondMember.display_name}.`
                      : `«${household.name}» todavía espera a tu pareja.`
                    : 'Comparte una lista con tu pareja. Es opcional: tu lista Para mí sigue siendo solo tuya.'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild variant="outline">
                  <Link
                    to={profile.household_id ? '/app/hogar' : '/onboarding'}
                  >
                    {!profile.household_id
                      ? 'Crear o unirme a un hogar'
                      : secondMember
                        ? 'Ver hogar'
                        : 'Invitar a mi pareja'}
                    <ArrowRightIcon />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </div>
          <PasswordCard email={auth.user?.email ?? ''} />
        </div>
      </section>

      {items.length > 0 ? (
        <section aria-labelledby="estadisticas" className="flex flex-col gap-3">
          <h2 id="estadisticas" className="text-lg font-semibold">
            Estadísticas
          </h2>
          <StatsOverview
            items={items}
            reviews={reviews}
            members={members.map((member) => ({
              id: member.id,
              displayName: member.display_name,
            }))}
            viewerId={profile.id}
          />
        </section>
      ) : null}
    </div>
  )
}

function NameCard({ name }: { name: string }) {
  const auth = useAuth()
  const update = useUpdateDisplayName(auth.user)
  const [value, setValue] = useState(name)
  const trimmed = value.trim()

  function submit(event: FormEvent) {
    event.preventDefault()
    update.mutate(trimmed, {
      onSuccess: () => toast({ title: 'Nombre actualizado' }),
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tu nombre</CardTitle>
        <CardDescription>
          El que aparece en tu perfil y en tu hogar.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Input
              aria-label="Tu nombre"
              autoComplete="name"
              maxLength={NAME_MAX}
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
            <Button
              type="submit"
              disabled={!trimmed || trimmed === name || update.isPending}
            >
              {update.isPending ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
          {update.isError ? (
            <p role="alert" className="text-sm text-destructive">
              No se pudo guardar el nombre. Inténtalo de nuevo.
            </p>
          ) : null}
        </form>
      </CardContent>
    </Card>
  )
}

function PasswordCard({ email }: { email: string }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function sendReset() {
    const { error } = await sendPasswordResetEmail(email)
    if (error) {
      setError(errorMessage(error))
      return
    }
    toast({
      title: 'Te enviamos un correo',
      description: 'Abre el enlace para elegir una contraseña nueva.',
    })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (next.length < PASSWORD_MIN) {
      setError(`Usa al menos ${PASSWORD_MIN} caracteres.`)
      return
    }
    setError(null)
    setBusy(true)
    try {
      // An open session is not enough: whoever changes it must know the
      // current one.
      const check = await signInWithEmail(email, current)
      if (check.error) {
        setError(
          /invalid login credentials/i.test(check.error.message)
            ? 'La contraseña actual no es correcta.'
            : errorMessage(check.error),
        )
        return
      }
      const { error } = await updateUserPassword(next)
      if (error) {
        setError(errorMessage(error))
        return
      }
      setCurrent('')
      setNext('')
      toast({ title: 'Contraseña actualizada' })
    } catch {
      setError('No se pudo cambiar la contraseña. Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Contraseña</CardTitle>
        <CardDescription>
          Al menos {PASSWORD_MIN} caracteres.{' '}
          <button
            type="button"
            className="cursor-pointer underline"
            onClick={() => void sendReset()}
          >
            ¿La has olvidado?
          </button>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={(event) => void submit(event)} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="current-password">Contraseña actual</Label>
            <PasswordInput
              id="current-password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              required
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-password">Contraseña nueva</Label>
            <PasswordInput
              id="new-password"
              autoComplete="new-password"
              value={next}
              onChange={(event) => setNext(event.target.value)}
              required
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button
            type="submit"
            className="justify-self-start"
            disabled={busy || !current || !next}
          >
            {busy ? 'Guardando…' : 'Cambiar contraseña'}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
