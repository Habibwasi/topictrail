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

export function GridIcon(props: IconProps) {
  return <Svg {...props}><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></Svg>
}

export function ListIcon(props: IconProps) {
  return <Svg {...props}><path d="M9 6h11" /><path d="M9 12h11" /><path d="M9 18h11" /><path d="M4 6h.01" /><path d="M4 12h.01" /><path d="M4 18h.01" /></Svg>
}

export function CopyIcon(props: IconProps) {
  return <Svg {...props}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></Svg>
}

export function TrashIcon(props: IconProps) {
  return <Svg {...props}><path d="M4 7h16" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" /></Svg>
}

export function ArrowRightIcon(props: IconProps) {
  return <Svg {...props}><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></Svg>
}

export function ArrowLeftIcon(props: IconProps) {
  return <Svg {...props}><path d="M19 12H5" /><path d="m11 18-6-6 6-6" /></Svg>
}
