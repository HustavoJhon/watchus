import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function AuthLayout({
  title,
  description,
  children,
  className,
}: {
  title: string
  description?: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted/40 p-4 sm:p-6">
      <a href="/" className="flex flex-col items-center gap-1">
        <img src="/brand/watchus-mark.svg" alt="" className="size-14" />
        <span className="text-lg font-semibold">WatchUs</span>
      </a>
      <div className={cn('w-full max-w-sm', className)}>
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <h1 className="text-xl font-semibold">{title}</h1>
          {description ? (
            <p className="text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  )
}
