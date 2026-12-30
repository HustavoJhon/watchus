import { describe, expect, it } from 'vitest'
import {
  canManageSite,
  describeSiteError,
  normalizeSiteUrl,
  pendingSuggestions,
  siteHost,
  siteLogo,
  SUGGESTED_SITES,
} from '@/lib/watch-sites'

describe('normalizeSiteUrl', () => {
  it('assumes https and trims', () => {
    expect(normalizeSiteUrl('  netflix.com ')).toBe('https://netflix.com/')
    expect(normalizeSiteUrl('cine.example:8080/ver?a=1')).toBe(
      'https://cine.example:8080/ver?a=1',
    )
  })

  it('keeps an explicit http address', () => {
    expect(normalizeSiteUrl('HTTP://cine.example/x')).toBe(
      'http://cine.example/x',
    )
  })

  it.each([
    '',
    'netflix',
    'dos palabras.com',
    'javascript:alert(1)',
    'data:text/html,hola',
    'ftp://cine.example',
    'mailto:a@cine.example',
    'https://user:pass@cine.example',
    `https://cine.example/${'a'.repeat(2000)}`,
  ])('rejects %j', (raw) => {
    expect(normalizeSiteUrl(raw)).toBeNull()
  })
})

describe('suggestions', () => {
  it('are stored exactly as normalized', () => {
    for (const site of SUGGESTED_SITES) {
      expect(normalizeSiteUrl(site.url)).toBe(site.url)
    }
  })

  it('hide the ones already saved, whatever the path or www', () => {
    const names = pendingSuggestions([
      { url: 'https://netflix.com/browse' },
    ]).map((site) => site.name)
    expect(names).not.toContain('Netflix')
    expect(names).toContain('YouTube')
  })
})

describe('siteLogo', () => {
  it('exists on disk for every suggestion', () => {
    const files = Object.keys(import.meta.glob('/public/sites/*.webp'))
    for (const site of SUGGESTED_SITES) {
      expect(siteLogo(site.url)).toBe(site.logo)
      expect(files).toContain(`/public${site.logo}`)
    }
  })

  it('covers subdomains but not lookalike domains', () => {
    expect(siteLogo('https://app.plex.tv/desktop')).toBe('/sites/plex.webp')
    expect(siteLogo('https://notnetflix.com/')).toBeNull()
    expect(siteLogo('https://netflix.com.example/')).toBeNull()
  })
})

describe('canManageSite', () => {
  it('is for the author and their partner only', () => {
    expect(canManageSite({ created_by: 'me' }, 'me', undefined)).toBe(true)
    expect(canManageSite({ created_by: 'ella' }, 'me', 'ella')).toBe(true)
    expect(canManageSite({ created_by: 'otra' }, 'me', 'ella')).toBe(false)
    expect(canManageSite({ created_by: null }, undefined, undefined)).toBe(
      false,
    )
  })
})

describe('siteHost', () => {
  it('drops www', () => {
    expect(siteHost('https://www.netflix.com/browse')).toBe('netflix.com')
  })
})

describe('describeSiteError', () => {
  it('explains duplicates and a lagging schema', () => {
    expect(describeSiteError({ code: '23505' })).toMatch(/ya está/)
    expect(describeSiteError({ code: 'PGRST205' })).toMatch(/base de datos/)
    expect(describeSiteError(new Error('x'))).toMatch(/Inténtalo/)
  })
})
