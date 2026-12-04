interface HaulCastLogoProps {
  className?: string;
}

/**
 * Minimal brand mark combining a curved freight corridor path, weather-band wave,
 * and destination waypoint beacon.
 */
export function HaulCastLogo({ className = 'h-7 w-7' }: HaulCastLogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" fill="#18283E" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" stroke="#2D4363" />
      {/* Secondary weather contour arc */}
      <path
        d="M8.5 23.5C13.5 23.5 16.5 15 24 15"
        stroke="#5EEAD4"
        strokeOpacity="0.55"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Primary freight route curve */}
      <path
        d="M6.5 20.5C11.5 20.5 13 9.5 21.5 9.5"
        stroke="#0D9488"
        strokeWidth="2.75"
        strokeLinecap="round"
      />
      {/* Waypoint origin node */}
      <circle cx="6.5" cy="20.5" r="2" fill="#94A3B8" />
      {/* Waypoint destination beacon */}
      <circle cx="22.5" cy="9.5" r="3" fill="#FFFFFF" />
      <circle cx="22.5" cy="9.5" r="1.25" fill="#0D9488" />
    </svg>
  );
}
