// Small inline icons (BAC-94 R-5). All are decorative: the text or aria-label next to them names the control.

interface IconProps {
  size?: number;
}

/** The TopicTrail mark: a trail on a green tile (proposal `icons/mark.svg`). */
export function MarkIcon({ size = 26 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="7" fill="#17694F" />
      <path d="M7 19c3-8 6 0 9-6s3-4 5-4" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function CheckCircleIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="8" fill="#E3F0EA" />
      <path
        d="M5.5 9.2l2.2 2.2 4.8-4.8"
        stroke="#17694F"
        strokeWidth="1.8"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AlertCircleIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="8" fill="#C2410C" />
      <path d="M9 5v5M9 12.6v.4" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function PauseGlyph() {
  return (
    <span className="pause-glyph" aria-hidden="true">
      <span />
      <span />
    </span>
  );
}

export function ShieldIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 1.5l5.5 2v4c0 3.5-2.5 6-5.5 7-3-1-5.5-3.5-5.5-7v-4z" stroke="currentColor" strokeWidth="1.5" fill="none" />
    </svg>
  );
}

export function ExternalLinkIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M6 3H3v10h10v-3M9 2h5v5M14 2L7 9"
        stroke="currentColor"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BlockIcon({ size = 14 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r="5.5" stroke="currentColor" strokeWidth="1.5" fill="none" />
      <path d="M3 11L11 3" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function SwapIcon({ size = 20 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M4 7h11l-3-3M16 13H5l3 3"
        stroke="#8A6A12"
        strokeWidth="1.8"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AlertTriangleIcon({ size = 20 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 3l8 14H2z" stroke="#8A6A12" strokeWidth="1.6" fill="none" strokeLinejoin="round" />
      <path d="M10 8v4M10 14.6v.4" stroke="#8A6A12" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
