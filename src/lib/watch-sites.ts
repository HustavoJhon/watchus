import { supabase } from '@/lib/supabase'
import { isMissingTableError } from '@/lib/db-errors'
import type { Database } from '@/types/database'

export type WatchSiteRow = Database['public']['Tables']['watch_sites']['Row']

export interface WatchSiteInput {
  name: string
  url: string
}

export const SITE_NAME_MAX = 60
const SITE_URL_MAX = 2000

/** One-tap shortcuts; nothing is saved until the household picks one. */
export const SUGGESTED_SITES: WatchSiteInput[] = [
  { name: 'Netflix', url: 'https://www.netflix.com/' },
  { name: 'Prime Video', url: 'https://www.primevideo.com/' },
  { name: 'Disney+', url: 'https://www.disneyplus.com/' },
  { name: 'HBO Max', url: 'https://www.hbomax.com/' },
  { name: 'Crunchyroll', url: 'https://www.crunchyroll.com/' },
  { name: 'YouTube', url: 'https://www.youtube.com/' },
  { name: 'JustWatch', url: 'https://www.justwatch.com/' },
]

/**
 * Turns what the user typed into a web address, or null if it is not one.
 * `https://` is assumed when missing. Anything else (`javascript:`, `mailto:`,
 * embedded credentials, bare words) is refused: the result becomes an href.
 */
export function normalizeSiteUrl(raw: string): string | null {
  const text = raw.trim()
  if (!text || /\s/.test(text)) return null
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (url.username || url.password) return null
  if (!/^[^.]+(\.[^.]+)+$/.test(url.hostname)) return null
  return url.href.length <= SITE_URL_MAX ? url.href : null
}

/** Domain without `www.`, shown under the name and used as a default name. */
export function siteHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Suggestions whose domain is not in the list yet. */
export function pendingSuggestions(
  sites: Pick<WatchSiteRow, 'url'>[],
): WatchSiteInput[] {
  const hosts = new Set(sites.map((site) => siteHost(site.url)))
  return SUGGESTED_SITES.filter((site) => !hosts.has(siteHost(site.url)))
}

export function describeSiteError(error: unknown): string {
  if (isMissingTableError(error, 'watch_sites')) {
    return 'Esta sección aún no está disponible: falta actualizar la base de datos.'
  }
  if ((error as { code?: string } | null)?.code === '23505') {
    return 'Esa página ya está en la lista.'
  }
  return 'No se pudo guardar el cambio. Inténtalo de nuevo.'
}

/** The household's pages, oldest first. RLS limits them to the own household. */
export async function getWatchSites(): Promise<WatchSiteRow[]> {
  const { data, error } = await supabase
    .from('watch_sites')
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return data
}

/** The database fills in the household. */
export async function addWatchSite({ name, url }: WatchSiteInput) {
  const { error } = await supabase.from('watch_sites').insert({ name, url })
  if (error) throw error
}

export async function updateWatchSite(
  id: string,
  { name, url }: WatchSiteInput,
) {
  const { error } = await supabase
    .from('watch_sites')
    .update({ name, url })
    .eq('id', id)
  if (error) throw error
}

export async function deleteWatchSite(id: string) {
  const { error } = await supabase.from('watch_sites').delete().eq('id', id)
  if (error) throw error
}
