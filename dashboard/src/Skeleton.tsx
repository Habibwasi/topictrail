/** BAC-93 R-16: grey placeholder cards while the list loads. Hidden from assistive technology; the
 * status text "Loading your items…" stays for screen readers. No shimmer under reduced motion. */
export function SkeletonCards({ count = 6 }: { count?: number }) {
  return (
    <ul className="card-grid skeleton-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="card skeleton">
          <div className="preview preview-card shimmer" />
          <div className="card-body">
            <span className="skeleton-line shimmer short" />
            <span className="skeleton-line shimmer" />
            <span className="skeleton-line shimmer medium" />
          </div>
        </li>
      ))}
    </ul>
  )
}

/** The same placeholders as list rows, for the list view. */
export function SkeletonRows({ count = 6 }: { count?: number }) {
  return (
    <ul className="skeleton-rows" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="skeleton-row">
          <div className="preview preview-thumb shimmer" />
          <div className="skeleton-row-text">
            <span className="skeleton-line shimmer medium" />
            <span className="skeleton-line shimmer short" />
          </div>
        </li>
      ))}
    </ul>
  )
}
