interface HaulCastLogoProps {
  className?: string;
}

/**
 * Refined HaulCast brand mark: crisp slate frame, dual highway & weather contour,
 * and destination waypoint beacon.
 */
export function HaulCastLogo({ className = 'h-8 w-8' }: HaulCastLogoProps) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="36" height="36" rx="10" fill="#0F172A" />
      {/* Weather front secondary wave */}
      <path
        d="M9 26C14.5 26 17.5 17 26.5 17"
        stroke="#5EEAD4"
        strokeOpacity="0.55"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      {/* Primary commercial freight corridor */}
      <path
        d="M7.5 22.5C13 22.5 15 11 24 11"
        stroke="#0D9488"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* Origin waypoint */}
      <circle cx="7.5" cy="22.5" r="2.25" fill="#94A3B8" />
      {/* Destination waypoint */}
      <circle cx="25" cy="11" r="3.25" fill="#FFFFFF" />
      <circle cx="25" cy="11" r="1.4" fill="#0D9488" />
    </svg>
  );
}
