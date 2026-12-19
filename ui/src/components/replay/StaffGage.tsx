const TICKS = 20

/**
 * The enamel ruler bolted to a bridge pier, with the score as its water level. It only
 * shows what has been scored so far, so the scale can't give away what comes next.
 */
export function StaffGage({ points, className = '' }: { points: number; className?: string }) {
  const top = topOf(points)
  return (
    <div
      aria-hidden="true"
      className={`relative w-20 shrink-0 overflow-hidden rounded-sm border-2 border-neutral-800 bg-white text-neutral-900 dark:border-neutral-300 ${className}`}
    >
      <div
        className="absolute inset-x-0 bottom-0 border-t-3 border-(--team) bg-[color-mix(in_oklab,var(--team)_45%,white)]"
        style={{
          height: `${((points / top) * TICKS * 100) / (TICKS + 1)}%`,
        }}
      />
      {Array.from({ length: TICKS }, (_, index) => {
        const tick = index + 1
        const major = tick % 5 === 0
        return (
          <div
            key={tick}
            className="absolute left-0 flex -translate-y-1/2 items-center gap-1"
            style={{ top: `${100 - (tick / (TICKS + 1)) * 100}%` }}
          >
            <span className={`h-[3px] bg-current ${major ? 'w-7' : 'w-4'}`} />
            {major && (
              <span className="font-heading text-sm leading-none font-bold tabular-nums">
                {(top * tick) / TICKS}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** 40, 80, 160 and so on: the first that leaves room above the score. */
function topOf(points: number): number {
  let top = 40
  while (top < points) top *= 2
  return top
}
