import { createFileRoute, redirect } from '@tanstack/react-router'
import { catalogSearch } from '@/lib/catalog-filter'

/**
 * The pending queues (shared order + personal order, drag & drop) now live
 * inside Catálogo, in the «Por ver» view. The route stays so old links
 * and deep links keep working: `/app/watchlist` → `/app/catalog?view=queue`.
 */
export const Route = createFileRoute('/_authenticated/app/watchlist')({
  beforeLoad: () => {
    throw redirect({
      to: '/app/catalog',
      search: catalogSearch({ view: 'queue' }),
    })
  },
  component: () => null,
})
