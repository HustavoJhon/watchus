import { createFileRoute, redirect } from '@tanstack/react-router'
import { listSearch } from '@/lib/lists'

/**
 * Old address of the pending queues. Kept so links and bookmarks keep working:
 * `/app/watchlist` → `/app/lista/hogar`.
 */
export const Route = createFileRoute('/_authenticated/app/watchlist')({
  beforeLoad: () => {
    throw redirect({
      to: '/app/lista/$list',
      params: { list: 'hogar' },
      search: listSearch(),
    })
  },
  component: () => null,
})
