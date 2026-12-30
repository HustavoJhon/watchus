import { useId } from 'react'
import type { ReactNode } from 'react'

/** A titled row of cards that scrolls sideways. */
export function PosterRow({
  title,
  action,
  children,
}: {
  title: string
  action?: ReactNode
  children: ReactNode[]
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <header className="flex items-center justify-between gap-2">
        <h2 id={id} className="text-lg font-semibold">
          {title}
        </h2>
        {action}
      </header>
      <ul className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pt-0.5 pb-2 sm:-mx-6 sm:scroll-px-6 sm:gap-4 sm:px-6">
        {children.map((child, index) => (
          <li
            key={index}
            className="w-32 shrink-0 snap-start list-none sm:w-40"
          >
            {child}
          </li>
        ))}
      </ul>
    </section>
  )
}
