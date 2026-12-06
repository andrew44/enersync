import { useEffect, useRef, useState } from 'react'
import { energyVars } from '../lib/colors'

const STAR_PATH =
  'M12 2.6l2.83 5.73 6.33.92-4.58 4.46 1.08 6.3L12 17.03l-5.66 2.98 1.08-6.3L2.84 9.25l6.33-.92z'

/** A row of five stars. `onPick` makes them clickable. */
export function Stars({
  value,
  size = 15,
  dim = false,
  onPick,
  className = '',
  count = 5
}: {
  value: number
  size?: number
  dim?: boolean
  onPick?: (n: number) => void
  className?: string
  /** How many stars to draw (5 for a rating). */
  count?: number
}) {
  const [hover, setHover] = useState(0)
  const shown = hover || value
  return (
    <span
      className={`stars ${dim ? 'stars--dim' : ''} ${onPick ? 'stars--pick' : ''} ${className}`}
      onMouseLeave={() => setHover(0)}
      role={onPick ? 'radiogroup' : 'img'}
      aria-label={`${value} star${value === 1 ? '' : 's'}`}
    >
      {Array.from({ length: count }, (_, i) => i + 1).map((n) => {
        const on = n <= shown
        const star = (
          <svg width={size} height={size} viewBox="0 0 24 24" className={on ? 'star star--on' : 'star'} aria-hidden>
            <path d={STAR_PATH} />
          </svg>
        )
        return onPick ? (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n === 1 ? '' : 's'}`}
            className="star-btn"
            onMouseEnter={() => setHover(n)}
            onFocus={() => setHover(n)}
            onBlur={() => setHover(0)}
            onClick={() => onPick(n)}
          >
            {star}
          </button>
        ) : (
          <span key={n}>{star}</span>
        )
      })}
    </span>
  )
}

export function EnergyBadge({ energy, size = 'md', conflict = false }: { energy: number | null; size?: 'sm' | 'md' | 'lg'; conflict?: boolean }) {
  if (!energy) {
    return (
      <span className={`ebadge ebadge--${size} ebadge--none`} title="No energy level found">
        –
      </span>
    )
  }
  return (
    <span className={`ebadge ebadge--${size}`} style={energyVars(energy)} title={`Energy ${energy}`}>
      {energy}
      {conflict && <i className="ebadge__flag" title="Sources disagree" />}
    </span>
  )
}

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="logo">
      <defs>
        <linearGradient id="lg-bars" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#3d7bff" />
          <stop offset="0.45" stopColor="#1fe0a8" />
          <stop offset="0.7" stopColor="#ffab2e" />
          <stop offset="1" stopColor="#ff2d6f" />
        </linearGradient>
      </defs>
      <rect x="6" y="38" width="9" height="20" rx="3" fill="url(#lg-bars)" />
      <rect x="19" y="30" width="9" height="28" rx="3" fill="url(#lg-bars)" />
      <rect x="32" y="22" width="9" height="36" rx="3" fill="url(#lg-bars)" />
      <rect x="45" y="30" width="9" height="28" rx="3" fill="url(#lg-bars)" opacity="0.35" />
      <path d="M50 4l2.6 6.4L59 13l-6.4 2.6L50 22l-2.6-6.4L41 13l6.4-2.6z" fill="#ffd34d" />
    </svg>
  )
}

/** Animates a number toward its target. */
export function CountUp({ value, className }: { value: number; className?: string }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  const shownRef = useRef(value)
  useEffect(() => {
    from.current = shownRef.current
    const start = performance.now()
    const dur = 520
    let raf = 0
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / dur)
      const eased = 1 - Math.pow(1 - k, 3)
      const v = Math.round(from.current + (value - from.current) * eased)
      shownRef.current = v
      setShown(v)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <span className={className}>{shown.toLocaleString('en-US')}</span>
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`toggle ${checked ? 'toggle--on' : ''}`} onClick={() => onChange(!checked)}>
      <span className="toggle__knob" />
    </button>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  small = false
}: {
  value: T
  options: { value: T; label: string; title?: string }[]
  onChange: (v: T) => void
  small?: boolean
}) {
  return (
    <div className={`seg ${small ? 'seg--sm' : ''}`} role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          className={`seg__opt ${o.value === value ? 'seg__opt--on' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
