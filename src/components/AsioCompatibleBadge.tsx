export function AsioCompatibleBadge({
  compact = false,
  showTrademark = true,
}: {
  compact?: boolean;
  showTrademark?: boolean;
}) {
  return (
    <div
      className="asio-compatible-wrap"
      style={{
        display: 'flex',
        flexDirection: compact ? 'row' : 'column',
        alignItems: compact ? 'center' : 'flex-start',
        gap: compact ? 8 : 4,
      }}
    >
      <svg
        width={compact ? 94 : 116}
        height={compact ? 28 : 34}
        viewBox="0 0 132 38"
        role="img"
        aria-label="Steinberg ASIO Compatible"
        style={{ display: 'block', flexShrink: 0 }}
      >
        <rect
          x="1"
          y="1"
          width="130"
          height="36"
          rx="4"
          fill="#111317"
          stroke="currentColor"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
        <polygon points="10,19 20,11 20,27" fill="#E6E8EB" />
        <polygon points="122,19 112,11 112,27" fill="#E6E8EB" />
        <text
          x="66"
          y="19"
          textAnchor="middle"
          fill="#FFFFFF"
          fontFamily="'Plus Jakarta Sans', sans-serif"
          fontWeight="800"
          fontSize="14"
          letterSpacing="1.8"
        >
          ASIO
        </text>
        <text
          x="93"
          y="12"
          fill="#9AA0A6"
          fontFamily="'Plus Jakarta Sans', sans-serif"
          fontWeight="700"
          fontSize="7"
        >
          ®
        </text>
        <text
          x="66"
          y="31"
          textAnchor="middle"
          fill="#9AA0A6"
          fontFamily="'IBM Plex Mono', monospace"
          fontWeight="600"
          fontSize="7.2"
          letterSpacing="2.1"
        >
          COMPATIBLE
        </text>
      </svg>

      {showTrademark && (
        <span
          style={{
            fontSize: 10,
            lineHeight: 1.3,
            color: 'var(--md-sys-color-on-surface-variant)',
          }}
        >
          ASIO is a registered trademark of Steinberg Media Technologies GmbH.
        </span>
      )}
    </div>
  );
}
