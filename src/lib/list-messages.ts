import type { CatalogItem, WatchStatus } from '@/lib/catalog'
import { watchlistScopeLabel } from '@/lib/watchlist'
import type { WatchlistScope } from '@/lib/watchlist'

function messageOf(error: unknown): string {
  if (typeof error === 'string') return error
  if (error && typeof error === 'object' && 'message' in error) {
    const { message } = error as { message: unknown }
    if (typeof message === 'string') return message
  }
  return ''
}

/**
 * Turns a refusal from the list RPCs (`add_title_to_list`, `set_title_status`,
 * `remove_title_from_list`) into a sentence worth showing. The server words its
 * errors in English for logs; the user reads Spanish.
 */
export function describeListError(error: unknown, titleName: string): string {
  const raw = messageOf(error)
  if (/partner already started/i.test(raw)) {
    return `Tu pareja ya empezó «${titleName}». Márcalo como visto o déjalo en Hogar.`
  }
  if (/not in this list/i.test(raw)) {
    return `«${titleName}» ya no estaba en la lista. Se ha actualizado.`
  }
  if (/household/i.test(raw)) {
    return 'Necesitas pertenecer a un hogar para usar Hogar.'
  }
  if (/completion date/i.test(raw)) {
    return 'Esa fecha no es válida.'
  }
  if (/not authenticated/i.test(raw)) {
    return 'Tu sesión ha caducado. Vuelve a iniciar sesión.'
  }
  if (/title not found/i.test(raw)) {
    return `«${titleName}» ya no está en el catálogo.`
  }
  return titleName
}

/**
 * Toast title after a status change, saying where the title went. In Hogar a
 * title the partner has not finished stays, and the message says so.
 */
export function statusToastTitle(
  item: CatalogItem,
  scope: WatchlistScope,
  status: WatchStatus,
): string {
  if (status === 'watching') return 'Viendo'
  if (status === 'watchlist')
    return `Pendiente en ${watchlistScopeLabel(scope)}`
  const partnerPending =
    scope === 'shared' &&
    item.partnerShared != null &&
    item.partnerShared.status !== 'watched'
  return partnerPending
    ? 'Visto · sigue en Hogar hasta que tu pareja lo termine'
    : `Visto · sale de ${watchlistScopeLabel(scope)}`
}
