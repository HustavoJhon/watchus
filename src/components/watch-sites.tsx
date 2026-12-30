import { useState } from 'react'
import type { FormEvent } from 'react'
import { ExternalLinkIcon, PencilIcon, PlusIcon, TrashIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth'
import { isMissingTableError } from '@/lib/db-errors'
import {
  useHouseholdContext,
  useWatchSiteMutations,
  useWatchSites,
} from '@/lib/queries'
import { toast } from '@/lib/toast'
import {
  canManageSite,
  describeSiteError,
  normalizeSiteUrl,
  pendingSuggestions,
  SITE_NAME_MAX,
  siteHost,
  siteLogo,
} from '@/lib/watch-sites'
import type { WatchSiteInput, WatchSiteRow } from '@/lib/watch-sites'

function toastError(error: unknown) {
  toast({ title: describeSiteError(error), variant: 'destructive' })
}

/** «Dónde ver»: everyone's shared list of pages to watch titles on. */
export function WatchSites() {
  const auth = useAuth()
  const sitesQuery = useWatchSites(auth.user)
  const { secondMember } = useHouseholdContext(auth.user)
  const { add, update, remove } = useWatchSiteMutations()
  const [editingId, setEditingId] = useState<string | null>(null)

  if (sitesQuery.isLoading) {
    return <Skeleton className="h-48 w-full rounded-lg" />
  }

  if (!sitesQuery.data) {
    return (
      <Card className="flex flex-col items-start gap-2 bg-destructive/10 p-4">
        <p role="alert" className="text-sm text-destructive">
          {isMissingTableError(sitesQuery.error, 'watch_sites')
            ? describeSiteError(sitesQuery.error)
            : 'No se pudieron cargar las páginas.'}
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void sitesQuery.refetch()}
        >
          Reintentar
        </Button>
      </Card>
    )
  }

  const sites = sitesQuery.data
  const suggestions = pendingSuggestions(sites)

  function removeSite(site: WatchSiteRow) {
    remove.mutate(site.id, {
      onSuccess: () =>
        toast({
          title: `«${site.name}» eliminada`,
          duration: 6000,
          action: {
            label: 'Deshacer',
            onClick: () =>
              add.mutate(
                { name: site.name, url: site.url },
                { onError: toastError },
              ),
          },
        }),
      onError: toastError,
    })
  }

  return (
    <>
      {sites.length === 0 ? (
        <Card className="bg-muted/40 p-6 text-center text-sm text-muted-foreground">
          Todavía no hay páginas. Añade la primera con su enlace o elige una
          sugerencia.
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {sites.map((site) => (
            <li key={site.id}>
              {editingId === site.id ? (
                <Card className="p-4">
                  <SiteForm
                    site={site}
                    busy={update.isPending}
                    submitLabel="Guardar"
                    onCancel={() => setEditingId(null)}
                    onSubmit={async (input) => {
                      await update.mutateAsync({ id: site.id, input })
                      setEditingId(null)
                    }}
                  />
                </Card>
              ) : (
                <SiteCard
                  site={site}
                  canManage={canManageSite(
                    site,
                    auth.user?.id,
                    secondMember?.id,
                  )}
                  busy={remove.isPending}
                  onEdit={() => setEditingId(site.id)}
                  onRemove={() => removeSite(site)}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      <Card className="flex flex-col gap-4 p-4">
        <div>
          <h2 className="text-base font-semibold">Añadir página</h2>
          <p className="text-xs text-muted-foreground">
            La verán todas las personas que usan WatchUs, no solo tu hogar.
          </p>
        </div>
        <SiteForm
          busy={add.isPending}
          submitLabel="Añadir"
          onSubmit={(input) => add.mutateAsync(input)}
        />
        {suggestions.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">Sugerencias</p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((site) => (
                <Button
                  key={site.url}
                  type="button"
                  variant="outline"
                  disabled={add.isPending}
                  aria-label={`Añadir ${site.name}`}
                  onClick={() => add.mutate(site, { onError: toastError })}
                >
                  <img
                    src={site.logo}
                    alt=""
                    className="size-5 rounded-sm object-contain"
                  />
                  {site.name}
                  <PlusIcon />
                </Button>
              ))}
            </div>
          </div>
        ) : null}
      </Card>
    </>
  )
}

/** The service's logo, or the initial for pages the app does not know. */
function SiteIcon({ site }: { site: WatchSiteRow }) {
  const logo = siteLogo(site.url)
  if (logo) {
    return (
      <img
        src={logo}
        alt=""
        className="size-9 shrink-0 rounded-md object-contain"
      />
    )
  }
  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/15 font-semibold text-primary uppercase"
    >
      {site.name.trim().slice(0, 1)}
    </span>
  )
}

function SiteCard({
  site,
  canManage,
  busy,
  onEdit,
  onRemove,
}: {
  site: WatchSiteRow
  canManage: boolean
  busy: boolean
  onEdit: () => void
  onRemove: () => void
}) {
  return (
    <Card className="flex-row items-center gap-1 p-2">
      <a
        href={site.url}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex min-w-0 flex-1 items-center gap-3 rounded-lg p-2 transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <SiteIcon site={site} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {site.name}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {siteHost(site.url)}
          </span>
        </span>
        <ExternalLinkIcon className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
        <span className="sr-only">(se abre en otra pestaña)</span>
      </a>
      {canManage ? (
        <>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Editar ${site.name}`}
            onClick={onEdit}
          >
            <PencilIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={busy}
            aria-label={`Eliminar ${site.name}`}
            className="text-muted-foreground hover:text-destructive"
            onClick={onRemove}
          >
            <TrashIcon />
          </Button>
        </>
      ) : null}
    </Card>
  )
}

function SiteForm({
  site,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  site?: WatchSiteRow
  busy: boolean
  submitLabel: string
  onSubmit: (input: WatchSiteInput) => Promise<unknown>
  onCancel?: () => void
}) {
  const [name, setName] = useState(site?.name ?? '')
  const [url, setUrl] = useState(site?.url ?? '')
  const [error, setError] = useState<string | null>(null)
  const idPrefix = site?.id ?? 'new-site'

  async function submit(event: FormEvent) {
    event.preventDefault()
    const normalized = normalizeSiteUrl(url)
    if (!normalized) {
      setError('Escribe un enlace válido, por ejemplo netflix.com.')
      return
    }
    setError(null)
    try {
      await onSubmit({
        name: name.trim() || siteHost(normalized).slice(0, SITE_NAME_MAX),
        url: normalized,
      })
      if (!site) {
        setName('')
        setUrl('')
      }
    } catch (failure) {
      setError(describeSiteError(failure))
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-url`}>Enlace</Label>
        <Input
          id={`${idPrefix}-url`}
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://…"
          value={url}
          disabled={busy}
          aria-invalid={error != null}
          aria-describedby={error ? `${idPrefix}-error` : undefined}
          onChange={(event) => setUrl(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-name`}>Nombre (opcional)</Label>
        <Input
          id={`${idPrefix}-name`}
          autoComplete="off"
          maxLength={SITE_NAME_MAX}
          value={name}
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      {error ? (
        <p
          id={`${idPrefix}-error`}
          role="alert"
          className="text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || url.trim() === ''}>
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onCancel}
          >
            Cancelar
          </Button>
        ) : null}
      </div>
    </form>
  )
}
