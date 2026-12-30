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

export interface SuggestedSite extends WatchSiteInput {
  /** Any address on this domain or its subdomains is the same service. */
  domain: string
  /** Bundled in `public/sites/`, so showing it asks nothing of third parties. */
  logo: string
}

/** One-tap shortcuts; nothing is saved until someone picks one. */
export const SUGGESTED_SITES: SuggestedSite[] = [
  {
    name: 'Netflix',
    url: 'https://www.netflix.com/',
    domain: 'netflix.com',
    logo: '/sites/netflix.webp',
  },
  {
    name: 'Prime Video',
    url: 'https://www.primevideo.com/',
    domain: 'primevideo.com',
    logo: '/sites/prime-video.webp',
  },
  {
    name: 'Disney+',
    url: 'https://www.disneyplus.com/',
    domain: 'disneyplus.com',
    logo: '/sites/disney-plus.webp',
  },
  {
    name: 'HBO Max',
    url: 'https://www.hbomax.com/',
    domain: 'hbomax.com',
    logo: '/sites/hbo-max.webp',
  },
  {
    name: 'Crunchyroll',
    url: 'https://www.crunchyroll.com/',
    domain: 'crunchyroll.com',
    logo: '/sites/crunchyroll.webp',
  },
  {
    name: 'YouTube',
    url: 'https://www.youtube.com/',
    domain: 'youtube.com',
    logo: '/sites/youtube.webp',
  },
  {
    name: 'Pluto TV',
    url: 'https://pluto.tv/',
    domain: 'pluto.tv',
    logo: '/sites/pluto-tv.webp',
  },
  {
    name: 'ViX',
    url: 'https://vix.com/',
    domain: 'vix.com',
    logo: '/sites/vix.webp',
  },
  {
    name: 'Plex',
    url: 'https://watch.plex.tv/',
    domain: 'plex.tv',
    logo: '/sites/plex.webp',
  },
  {
    name: 'Internet Archive',
    url: 'https://archive.org/details/movies',
    domain: 'archive.org',
    logo: '/sites/internet-archive.webp',
  },
  {
    name: 'JustWatch',
    url: 'https://www.justwatch.com/',
    domain: 'justwatch.com',
    logo: '/sites/justwatch.webp',
  },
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

function belongsTo(url: string, domain: string): boolean {
  const host = siteHost(url)
  return host === domain || host.endsWith(`.${domain}`)
}

/** Logo of a known service, or null for any other page. */
export function siteLogo(url: string): string | null {
  return (
    SUGGESTED_SITES.find((site) => belongsTo(url, site.domain))?.logo ?? null
  )
}

/** Suggestions whose service is not in the list yet. */
export function pendingSuggestions(
  sites: Pick<WatchSiteRow, 'url'>[],
): SuggestedSite[] {
  return SUGGESTED_SITES.filter(
    (suggestion) =>
      !sites.some((site) => belongsTo(site.url, suggestion.domain)),
  )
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

/**
 * Whether the viewer may edit or remove a page: they or their partner added it.
 * RLS decides; this only hides buttons that would do nothing.
 */
export function canManageSite(
  site: Pick<WatchSiteRow, 'created_by'>,
  userId: string | undefined,
  partnerId: string | undefined,
): boolean {
  return (
    site.created_by != null &&
    (site.created_by === userId || site.created_by === partnerId)
  )
}

/** Everyone's pages, oldest first. */
export async function getWatchSites(): Promise<WatchSiteRow[]> {
  const { data, error } = await supabase
    .from('watch_sites')
    .select('*')
    .order('created_at', { ascending: true })
  if (error) throw error
  return data
}

/** The database fills in the author. */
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
