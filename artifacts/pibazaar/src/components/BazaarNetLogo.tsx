interface BazaarNetLogoProps {
  size?: number
  className?: string
}

/**
 * Original geometric BazaarNet emblem: a clean woven market-bag / grid motif
 * in deep ocean teal (#0F6B73) and warm sand (#F5EDE0). Never uses the Pi symbol.
 */
export default function BazaarNetLogo({ size = 36, className = '' }: BazaarNetLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="bn-teal" x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#17808A" />
          <stop offset="55%" stopColor="#0F6B73" />
          <stop offset="100%" stopColor="#0B555C" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="12" fill="url(#bn-teal)" />
      {/* Market bag handle arch */}
      <path
        d="M14.5 15V13C14.5 10.2386 16.7386 8 19.5 8H20.5C23.2614 8 25.5 10.2386 25.5 13V15"
        stroke="#F5EDE0"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      {/* Market bag body */}
      <rect x="10.5" y="15" width="19" height="16.5" rx="4" fill="#F5EDE0" />
      {/* Woven-grid interior motif */}
      <path d="M16.5 18.5V28M23.5 18.5V28M13.5 22H26.5M13.5 25.5H26.5" stroke="#0F6B73" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}
