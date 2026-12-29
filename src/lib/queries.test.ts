import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import {
  queryKeys,
  sharedProgressIndex,
  titleSearchOptions,
} from '@/lib/queries'
import { resetGenreNamesCache } from '@/lib/tmdb/genres'

describe('queryKeys', () => {
  it('scopes profile, household and member queries by id', () => {
    expect(queryKeys.profile('user-1')).toEqual(['profile', 'user-1'])
    expect(queryKeys.household('h-1')).toEqual(['household', 'h-1'])
    expect(queryKeys.householdProfiles('h-1')).toEqual([
      'household_profiles',
      'h-1',
    ])
  })

  it('keeps "no household" queries distinct from a real one', () => {
    expect(queryKeys.household(undefined)).not.toEqual(
      queryKeys.household('h-1'),
    )
    expect(queryKeys.householdProfiles(undefined)).not.toEqual(
      queryKeys.householdProfiles('h-1'),
    )
  })
})

describe('sharedProgressIndex', () => {
  it('is built once per response, and again for another viewer', () => {
    const rows = [
      {
        user_id: 'u1',
        title_id: 't1',
        scope: 'shared' as const,
        season_number: 1,
        episodes: [1],
        last_watched_at: '2026-12-01T00:00:00Z',
      },
    ]
    const first = sharedProgressIndex(rows, 'u1')
    expect(sharedProgressIndex(rows, 'u1')).toBe(first)
    expect(sharedProgressIndex([...rows], 'u1')).not.toBe(first)
    expect(sharedProgressIndex(rows, 'u2').get('t1')?.ownShared).toBeNull()
  })
})

describe('titleSearchOptions under fast typing', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    resetGenreNamesCache()
  })

  /**
   * fetch stub whose search responses resolve only when the test says so, and
   * that rejects like the real fetch when its signal is aborted.
   */
  function controllableFetch() {
    const pending = new Map<
      string,
      { resolve: (body: unknown) => void; signal: AbortSignal }
    >()
    const fetchMock = vi
      .fn()
      .mockImplementation((input: string, init: RequestInit) => {
        const url = new URL(input)
        if (url.pathname.includes('/genre/')) {
          return Promise.resolve(json({ genres: [] }))
        }
        return new Promise((resolve, reject) => {
          const signal = init.signal as AbortSignal
          signal.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          )
          pending.set(url.searchParams.get('query') ?? '', {
            resolve: (body) => resolve(json(body)),
            signal,
          })
        })
      })
    vi.stubGlobal('fetch', fetchMock)
    return { fetchMock, pending }
  }

  function json(body: unknown): Response {
    return {
      ok: true,
      status: 200,
      json: () => Promise.resolve(body),
    } as unknown as Response
  }

  function page(title: string) {
    return {
      page: 1,
      total_pages: 1,
      results: [{ id: title.length, media_type: 'movie', title }],
    }
  }

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('shows only the latest query and aborts the superseded request', async () => {
    vi.stubEnv('VITE_TMDB_API_KEY', 'secret')
    const { pending } = controllableFetch()
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const observer = new QueryObserver(client, titleSearchOptions('dar'))
    const unsubscribe = observer.subscribe(() => {})
    await flush()

    observer.setOptions(titleSearchOptions('dark'))
    await flush()

    // The old request was cancelled at the fetch level.
    expect(pending.get('dar')?.signal.aborted).toBe(true)

    // Responses arrive out of order: the newest first, then the stale one.
    pending.get('dark')?.resolve(page('Dark'))
    await flush()
    pending.get('dar')?.resolve(page('Dar'))
    await flush()

    const result = observer.getCurrentResult()
    expect(result.data?.candidates.map((c) => c.title)).toEqual(['Dark'])
    expect(result.isError).toBe(false)
    unsubscribe()
    client.clear()
  })

  it('serves a repeated search from cache without a new request', async () => {
    vi.stubEnv('VITE_TMDB_API_KEY', 'secret')
    const { fetchMock, pending } = controllableFetch()
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const first = client.fetchQuery(titleSearchOptions('dune'))
    await flush()
    pending.get('dune')?.resolve(page('Dune'))
    await first

    const searchCalls = () =>
      fetchMock.mock.calls.filter(([input]) =>
        String(input).includes('/search/'),
      ).length
    expect(searchCalls()).toBe(1)
    await client.fetchQuery(titleSearchOptions('dune'))
    expect(searchCalls()).toBe(1)
    client.clear()
  })

  it('never fires a request for a blank query', () => {
    expect(titleSearchOptions('   ').enabled).toBe(false)
  })
})
