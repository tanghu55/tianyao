import { useId, type JSX } from 'react'

export function Logo({ size = 38, glow = true }: { size?: number; glow?: boolean }): JSX.Element {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '')
  const bg = `lg-bg-${raw}`
  const accent = `lg-ac-${raw}`
  const core = `lg-core-${raw}`
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="logo-svg"
      style={glow ? { filter: 'drop-shadow(0 6px 18px rgba(94,234,212,.22))' } : undefined}
    >
      <defs>
        <linearGradient id={bg} x1="6" y1="4" x2="58" y2="62" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1a2744" />
          <stop offset="0.55" stopColor="#0c1427" />
          <stop offset="1" stopColor="#060a14" />
        </linearGradient>
        <linearGradient id={accent} x1="9" y1="12" x2="55" y2="52" gradientUnits="userSpaceOnUse">
          <stop stopColor="#5eead4" />
          <stop offset="0.52" stopColor="#8b8cff" />
          <stop offset="1" stopColor="#fbbf77" />
        </linearGradient>
        <radialGradient id={core} cx="0.34" cy="0.28" r="0.85">
          <stop stopColor="#ffffff" />
          <stop offset="0.4" stopColor="#9ff5e8" />
          <stop offset="0.8" stopColor="#5eead4" />
          <stop offset="1" stopColor="#7c8cff" />
        </radialGradient>
      </defs>
      <rect x="1.5" y="1.5" width="61" height="61" rx="18" fill={`url(#${bg})`} />
      <rect x="2" y="2" width="60" height="60" rx="17.5" stroke="rgba(255,255,255,.16)" strokeWidth="1.2" />
      <ellipse cx="32" cy="32" rx="22.5" ry="10.5" stroke={`url(#${accent})`} strokeWidth="2" transform="rotate(-28 32 32)" opacity="0.95" />
      <ellipse cx="32" cy="32" rx="22.5" ry="10.5" stroke={`url(#${accent})`} strokeWidth="1.2" transform="rotate(46 32 32)" opacity="0.5" />
      <circle cx="32" cy="32" r="14" fill="#5eead4" opacity="0.14" />
      <circle cx="32" cy="32" r="8.6" fill={`url(#${core})`} />
      <circle cx="51.5" cy="21" r="2.8" fill="#fbbf77" />
      <circle cx="15.5" cy="42.5" r="2" fill="#8b8cff" />
    </svg>
  )
}
