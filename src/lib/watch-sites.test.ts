import { describe, expect, it } from 'vitest'
import {
  describeSiteError,
  normalizeSiteUrl,
  pendingSuggestions,
  siteHost,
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
