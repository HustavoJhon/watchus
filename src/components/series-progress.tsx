import { cn } from '@/lib/utils'

/** Thin progress bar; `label` is what assistive technology reads. */
export function ProgressBar({
  percent,
  label,
  className,
  tone = 'primary',
}: {
  percent: number
  label: string
  className?: string
  tone?: 'primary' | 'muted'
}) {
  const value = Math.max(0, Math.min(100, percent))
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-label={label}
      className={cn(
        'h-1 w-full overflow-hidden rounded-full bg-muted',
        className,
      )}
    >
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-300',
          tone === 'primary' ? 'bg-watching' : 'bg-muted-foreground/50',
        )}
        style={{ width: `${value}%` }}
      />
    </div>
  )
}
