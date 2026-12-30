import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

const colors = [
  'bg-chart-1',
  'bg-chart-2',
  'bg-chart-3',
  'bg-chart-4',
  'bg-chart-5',
]

/** Initials on a color of their own: the same person always gets the same one. */
export function UserAvatar({
  id,
  name,
  size,
  className,
}: {
  id: string
  name: string
  size?: 'default' | 'sm' | 'lg'
  className?: string
}) {
  const hash = [...id].reduce((sum, char) => sum + char.charCodeAt(0), 0)
  return (
    <Avatar size={size} className={className} aria-hidden>
      <AvatarFallback
        className={cn(
          'text-[length:inherit] font-semibold text-background',
          colors[hash % colors.length],
        )}
      >
        {name.trim().slice(0, 2).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  )
}
