import { createFileRoute, redirect } from '@tanstack/react-router'
import { parseCatalogSearch } from '@/lib/catalog-filter'
import { listSearch } from '@/lib/lists'

/**
 * The catalog views («Por ver», «Recientes», «Biblioteca») were replaced by the
 * two lists. The route stays so bookmarks and old links keep working: a link
 * narrowed to the personal queue opens Para mí, anything else opens Hogar, and
 * the text and type filters carry over.
 */
export const Route = createFileRoute('/_authenticated/app/catalog')({
  validateSearch: parseCatalogSearch,
  beforeLoad: ({ search }) => {
    throw redirect({
      to: '/app/lista/$list',
      params: { list: search.scope === 'personal' ? 'para-mi' : 'hogar' },
      search: listSearch({ q: search.query, type: search.type }),
    })
  },
  component: () => null,
})
