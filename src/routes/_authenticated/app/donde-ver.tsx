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
          Páginas para ver películas y series. Las añade la gente que usa
          WatchUs y las ve todo el mundo: comprueba la dirección antes de
          entrar.
        </p>
      </header>
      <WatchSites />
    </div>
  )
}
