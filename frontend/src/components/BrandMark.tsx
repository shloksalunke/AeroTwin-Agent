interface BrandMarkProps {
  className?: string;
  glow?: boolean;
}

/**
 * AeroTwin Agentic Flight Mark —
 * A swept delta aircraft intersecting an orbital reasoning arc and gold telemetry node.
 */
export default function BrandMark({
  className = "h-9 w-9",
  glow = true,
}: BrandMarkProps) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      {glow && (
        <span className="pointer-events-none absolute inset-0 rounded-[28%] bg-copper/20 blur-md" />
      )}
      <svg
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="relative h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id="at-copper-gold"
            x1="6"
            y1="6"
            x2="42"
            y2="42"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#E07A47" />
            <stop offset="0.55" stopColor="#D4AF63" />
            <stop offset="1" stopColor="#C45A28" />
          </linearGradient>
          <linearGradient
            id="at-wing-luxury"
            x1="12"
            y1="10"
            x2="36"
            y2="36"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#F4EFE6" />
            <stop offset="0.5" stopColor="#E07A47" />
            <stop offset="1" stopColor="#D4AF63" />
          </linearGradient>
        </defs>

        <rect
          x="1.5"
          y="1.5"
          width="45"
          height="45"
          rx="13"
          fill="#0E0E10"
          stroke="url(#at-copper-gold)"
          strokeOpacity="0.65"
          strokeWidth="1.25"
        />

        {/* Agentic orbital trajectory */}
        <ellipse
          cx="24"
          cy="24"
          rx="17"
          ry="8.5"
          transform="rotate(-32 24 24)"
          stroke="url(#at-copper-gold)"
          strokeOpacity="0.45"
          strokeWidth="1.15"
          strokeDasharray="3 2.5"
        />

        {/* Swept delta aircraft */}
        <path
          d="M11 31.5 24 10l13 21.5-13-5.8-13 5.8Z"
          fill="url(#at-wing-luxury)"
        />
        <path
          d="M24 25.7v11.8"
          stroke="#D4AF63"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        {/* Telemetry reasoning core */}
        <circle
          cx="24"
          cy="25.7"
          r="3"
          fill="#141210"
          stroke="#D4AF63"
          strokeWidth="1.75"
        />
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
    <span className={`flex items-baseline gap-2 ${className}`}>
      <span className="font-serif text-[19px] font-semibold tracking-tight text-ink-primary">
        AeroTwin
      </span>
      {!compact && (
        <span className="font-mono text-[9.5px] font-medium uppercase tracking-[0.22em] text-copper">
          Agent
        </span>
      )}
    </span>
  );
}
