import { createFileRoute, Outlet } from '@tanstack/react-router'
import { BottomNav } from '@/components/app-nav'

export const Route = createFileRoute('/_authenticated/app')({
  component: AppLayout,
})

function AppLayout() {
  return (
    <>
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col p-4 pb-24 sm:p-6 sm:pb-24 md:pb-10">
        <Outlet />
      </div>
      <BottomNav />
    </>
  )
}
