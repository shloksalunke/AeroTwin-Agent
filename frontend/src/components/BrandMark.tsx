interface BrandMarkProps {
  className?: string;
  glow?: boolean;
}

/**
 * AeroTwin mark — a delta wing on an orbital node.
 * Aviation (delta planform) + agentic (orbit ring and reasoning node).
 */
export default function BrandMark({ className = "h-9 w-9", glow = true }: BrandMarkProps) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      {glow && (
        <span className="pointer-events-none absolute inset-0 rounded-[30%] bg-jet/25 blur-lg" />
      )}
      <svg
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="at-mark" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
            <stop stopColor="#BDEBFF" />
            <stop offset="0.45" stopColor="#22D3EE" />
            <stop offset="1" stopColor="#8B7CF6" />
          </linearGradient>
          <linearGradient id="at-wing" x1="12" y1="12" x2="36" y2="34" gradientUnits="userSpaceOnUse">
            <stop stopColor="#E8F7FF" />
            <stop offset="0.5" stopColor="#7DD3FC" />
            <stop offset="1" stopColor="#22D3EE" />
          </linearGradient>
        </defs>

        <rect
          x="1.25"
          y="1.25"
          width="45.5"
          height="45.5"
          rx="13"
          fill="#060A12"
          stroke="url(#at-mark)"
          strokeOpacity="0.55"
          strokeWidth="1.2"
        />
        <path
          d="M24 6.5c8.6 0 15.6 6.2 16.9 14.3"
          stroke="url(#at-mark)"
          strokeOpacity="0.5"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
        <path
          d="M6.8 27.4C8.4 35 15.3 40.6 23.4 40.6"
          stroke="url(#at-mark)"
          strokeOpacity="0.32"
          strokeWidth="1.1"
          strokeLinecap="round"
        />

        <path
          d="M10.5 31.6 24 10.8l13.5 20.8-13.5-6.1-13.5 6.1Z"
          fill="url(#at-wing)"
          fillOpacity="0.92"
        />
        <path
          d="M24 25.5v12.9"
          stroke="url(#at-mark)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeOpacity="0.7"
        />
        <circle cx="24" cy="25.5" r="3.1" fill="#060A12" stroke="#F5B84A" strokeWidth="1.7" />
      </svg>
    </span>
  );
}

export function Wordmark({
  className = "",
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  return (
    <span className={`flex items-baseline gap-1.5 ${className}`}>
      <span className="font-display text-[15px] font-semibold tracking-tight text-white">
        AeroTwin
      </span>
      {!compact && (
        <span className="font-mono text-[9px] uppercase tracking-[0.26em] text-jet/80">
          agent
        </span>
      )}
    </span>
  );
}
