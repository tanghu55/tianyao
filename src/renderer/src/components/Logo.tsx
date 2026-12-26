import React, { type JSX } from 'react'

/** The Dock icon is rendered from this same SVG by scripts/build-icons.mjs. */
export function Logo({ size = 40, glow = false }: { size?: number; glow?: boolean }): JSX.Element {
  const id = React.useId()
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={glow ? 'logo-svg logo-glow' : 'logo-svg'}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={id + 'sun'} cx="32%" cy="13%" r="88%">
          <stop stopColor="#fff3b3" />
          <stop offset=".32" stopColor="#ffb445" />
          <stop offset=".67" stopColor="#ff6921" />
          <stop offset=".9" stopColor="#d83611" />
          <stop offset="1" stopColor="#ff802c" />
        </radialGradient>
        <linearGradient id={id + 'ring'} x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#ffa04c" />
          <stop offset=".24" stopColor="#ffdfa5" />
          <stop offset=".56" stopColor="#fff" />
          <stop offset=".86" stopColor="#ffe6bd" />
          <stop offset="1" stopColor="#ff8e33" />
        </linearGradient>
        <clipPath id={id + 'disc'}>
          <circle r="32" />
        </clipPath>
      </defs>
      <g transform="translate(50 50) rotate(-32)">
        <path d="M-54 0C-54-24 54-24 54 0H45C45-16-45-16-45 0Z" fill="#ec7628" />
        <circle r="32" fill={`url(#${id}sun)`} />
        <g clipPath={`url(#${id}disc)`}>
          <path d="M-36 8Q0 15 36 8V19Q0 32-36 19Z" fill="#771922" opacity=".6" />
          <path d="M-28-14A31 31 0 0 1 25-18Q2-44-28-14" fill="#fff5cb" />
        </g>
        <path d="M-54 0C-54 28 54 28 54 0C54-6 47.25-10.5 37.125-13.5C60-1 39 10 0 10S-60-1-37.125-13.5C-47.25-10.5-54-6-54 0Z" fill={`url(#${id}ring)`} />
        <g className="solar-flare" transform="translate(44 8)">
          <path d="M0-11C1-3 3-1 10 0C3 1 1 3 0 11C-1 3-3 1-10 0C-3-1-1-3 0-11Z" fill="white" />
        </g>
      </g>
    </svg>
  )
}

export type BrandIconName = 'overview' | 'server' | 'nodes' | 'connect' | 'logs' | 'settings' | 'add' | 'download' | 'upload' | 'latency' | 'route' | 'shield'

const BRAND_PATHS: Record<BrandIconName, string> = {
  overview: 'M3 19V5M3 19H21M6 14L10 9L14 12L20 5M16 5H20V9',
  server: 'M5 3H19Q21 3 21 5V9Q21 11 19 11H5Q3 11 3 9V5Q3 3 5 3ZM5 13H19Q21 13 21 15V19Q21 21 19 21H5Q3 21 3 19V15Q3 13 5 13ZM7 7H8M7 17H8',
  nodes: 'M3 5H9V11H3ZM15 3H21V9H15ZM10 15H16V21H10ZM9 7L15 6M7 11L11 15M17 9L14 15',
  connect: 'M12 2V11M7 5A9 9 0 1 0 17 5',
  logs: 'M4 4H20V20H4ZM8 9L11 12L8 15M13 15H16',
  settings: 'M3 7H7M13 7H21M3 17H12M18 17H21M7 7A3 3 0 1 0 13 7A3 3 0 1 0 7 7M12 17A3 3 0 1 0 18 17A3 3 0 1 0 12 17',
  add: 'M4 12H20M12 4V20',
  download: 'M12 3V16M6 10L12 16L18 10M4 20H20',
  upload: 'M12 16V3M6 9L12 3L18 9M4 20H20',
  latency: 'M2 13H7L10 5L14 19L17 13H22',
  route: 'M4 20L20 4M13 4H20V11M5 5L11 11M5 10V5H10',
  shield: 'M12 2L20 6V12Q20 18 12 22Q4 18 4 12V6ZM8.5 12L11 14.5L16 9.5'
}

/** 品牌线性图标：24 单位画布，线宽 1.65，颜色继承 currentColor */
export function BrandIcon({ name, size = 18 }: { name: BrandIconName; size?: number }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      className="brand-icon"
    >
      <path d={BRAND_PATHS[name]} />
    </svg>
  )
}
