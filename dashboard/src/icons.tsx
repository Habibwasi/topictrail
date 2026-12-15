import type { ReactNode } from 'react'

/** BAC-93: decorative SVG icons as JSX (no raw HTML, R-14 of BAC-61). Every icon is hidden from
 * assistive technology; the control around it carries the accessible name. */

interface IconProps {
  size?: number
}

function Svg({ size = 20, children }: IconProps & { children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  )
}

export function SearchIcon(props: IconProps) {
  return <Svg {...props}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>
}

/** The TopicTrail mark: a rising trail on the accent square. */
export function LogoMark() {
  return (
    <svg className="logo-mark" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <rect width="28" height="28" rx="7" />
      <path d="M8 18.5 12.5 14l3 3L20.5 10" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function ExternalLinkIcon(props: IconProps) {
  return <Svg {...props}><path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Svg>
}

export function MoreIcon(props: IconProps) {
  return <Svg {...props}><circle cx="5" cy="12" r="1.4" fill="currentColor" /><circle cx="12" cy="12" r="1.4" fill="currentColor" /><circle cx="19" cy="12" r="1.4" fill="currentColor" /></Svg>
}

/** The red play badge on video previews: a white triangle. */
export function PlayIcon() {
  return (
    <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true" focusable="false">
      <path d="M1 1.5v13a.8.8 0 0 0 1.2.7l10.6-6.5a.8.8 0 0 0 0-1.4L2.2.8A.8.8 0 0 0 1 1.5Z" fill="#fff" />
    </svg>
  )
}

/** An outlined shopping bag for shop previews. Never a price. */
export function BagIcon({ size = 56 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" aria-hidden="true" focusable="false">
      <path d="M9 16h30l-2.5 26h-25Z" />
      <path d="M17 20v-6a7 7 0 0 1 14 0v6" />
    </svg>
  )
}
