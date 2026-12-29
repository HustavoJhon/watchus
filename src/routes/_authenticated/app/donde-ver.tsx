import { createFileRoute } from '@tanstack/react-router'
import { WatchSites } from '@/components/watch-sites'

export const Route = createFileRoute('/_authenticated/app/donde-ver')({
  component: WatchSitesPage,
})

function WatchSitesPage() {
  return (
    <div className="flex flex-1 flex-col gap-4">
      <header>
        <h1 className="text-xl font-bold">Dónde ver</h1>
        <p className="text-sm text-muted-foreground">
          Las páginas donde ven películas y series. La lista es de todo el
          hogar.
        </p>
      </header>
      <WatchSites />
    </div>
  )
}
