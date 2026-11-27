/** Waystrider mark: a route line with a diamond waypoint. Drawn by hand, not an icon pack. */
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M2 18.5 L8.5 12 L13 15.5 L22 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="10.2" y="12.2" width="5.6" height="5.6" transform="rotate(45 13 15)" fill="var(--accent)" />
    </svg>
  );
}
