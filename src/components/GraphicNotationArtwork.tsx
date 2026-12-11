export function CmpMonogram({ className = 'w-9 h-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 44 44"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="1.5"
        y="1.5"
        width="41"
        height="41"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeOpacity="0.85"
      />
      {/* Proportional 5-line contemporary score geometry */}
      <line x1="8" y1="13" x2="36" y2="13" stroke="currentColor" strokeWidth="0.9" strokeOpacity="0.35" />
      <line x1="8" y1="18" x2="36" y2="18" stroke="currentColor" strokeWidth="0.9" strokeOpacity="0.55" />
      <line x1="8" y1="23" x2="36" y2="23" stroke="currentColor" strokeWidth="1.1" strokeOpacity="0.9" />
      <line x1="8" y1="28" x2="36" y2="28" stroke="currentColor" strokeWidth="0.9" strokeOpacity="0.55" />
      <line x1="8" y1="33" x2="36" y2="33" stroke="currentColor" strokeWidth="0.9" strokeOpacity="0.35" />
      {/* Abstract graphic notation gestures */}
      <circle cx="15" cy="23" r="3.2" fill="currentColor" />
      <path d="M18.2 23C22 14 26 14 29 23" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="29" cy="23" r="2.2" stroke="currentColor" strokeWidth="1.3" fill="none" />
      <line x1="29" y1="10" x2="29" y2="35" stroke="currentColor" strokeWidth="0.9" strokeDasharray="2 2" strokeOpacity="0.6" />
    </svg>
  );
}

/**
 * Original abstract contemporary music graphic notation composition.
 * Inspired by proportional time-bracket scores and spatial typography.
 */
export function GraphicNotationArtwork() {
  return (
    <svg
      viewBox="0 0 640 420"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-full h-auto select-none"
      role="img"
      aria-label="Çağdaş müzik grafik notasyon soyut kompozisyonu"
    >
      {/* Fine horizontal proportional measurement staves */}
      {[70, 82, 94, 106, 118].map((y, idx) => (
        <line
          key={`top-${y}`}
          x1="24"
          y1={y}
          x2="616"
          y2={y}
          stroke="currentColor"
          strokeWidth={idx === 2 ? '0.9' : '0.55'}
          strokeOpacity={idx === 2 ? '0.32' : '0.16'}
        />
      ))}

      {[248, 260, 272, 284, 296].map((y, idx) => (
        <line
          key={`bot-${y}`}
          x1="24"
          y1={y}
          x2="616"
          y2={y}
          stroke="currentColor"
          strokeWidth={idx === 2 ? '0.9' : '0.55'}
          strokeOpacity={idx === 2 ? '0.32' : '0.16'}
        />
      ))}

      {/* Vertical time-bracket divisions */}
      {[120, 268, 412, 540].map((x) => (
        <line
          key={`bar-${x}`}
          x1={x}
          y1="44"
          x2={x}
          y2="342"
          stroke="currentColor"
          strokeWidth="0.65"
          strokeDasharray="3 5"
          strokeOpacity="0.22"
        />
      ))}

      {/* Proportional acoustic gesture curves (top stave) */}
      <path
        d="M52 106 C 110 42, 178 148, 250 82 C 304 34, 360 124, 434 74 C 492 36, 542 96, 594 86"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeOpacity="0.78"
      />
      <path
        d="M52 118 C 128 84, 194 64, 278 112 C 344 150, 428 60, 524 108"
        stroke="#1E3A8A"
        className="dark:stroke-[#93C5FD]"
        strokeWidth="1.25"
        strokeOpacity="0.65"
      />

      {/* Dynamic time-bracket durations */}
      <rect x="136" y="168" width="118" height="2.2" fill="currentColor" fillOpacity="0.7" />
      <line x1="136" y1="162" x2="136" y2="176" stroke="currentColor" strokeWidth="1" strokeOpacity="0.7" />
      <line x1="254" y1="162" x2="254" y2="176" stroke="currentColor" strokeWidth="1" strokeOpacity="0.7" />

      <rect x="292" y="192" width="176" height="1.6" fill="currentColor" fillOpacity="0.45" />
      <circle cx="292" cy="192.8" r="3.5" fill="currentColor" fillOpacity="0.85" />
      <circle cx="468" cy="192.8" r="5" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.7" />

      {/* Lower polyphonic texture */}
      <path
        d="M44 296 L 146 254 L 222 284 L 318 242 L 420 278 L 516 248 L 592 264"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeOpacity="0.6"
      />
      <circle cx="146" cy="254" r="4.5" fill="currentColor" fillOpacity="0.85" />
      <circle cx="222" cy="284" r="3" fill="currentColor" fillOpacity="0.5" />
      <circle cx="318" cy="242" r="6" stroke="#9A3412" className="dark:stroke-[#FCA5A5]" strokeWidth="1.35" />
      <circle cx="318" cy="242" r="2" fill="#9A3412" className="dark:fill-[#FCA5A5]" />
      <circle cx="420" cy="278" r="3.5" fill="currentColor" fillOpacity="0.75" />
      <circle cx="516" cy="248" r="4.5" stroke="currentColor" strokeWidth="1.2" />

      {/* Microtonal pulse array */}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <line
          key={`pulse-${i}`}
          x1={442 + i * 16}
          y1={322 - (i % 3) * 8}
          x2={442 + i * 16}
          y2={336}
          stroke="currentColor"
          strokeWidth="1.2"
          strokeOpacity={0.25 + i * 0.08}
        />
      ))}

      {/* Subtle archival notation indices */}
      <text x="28" y="56" fill="currentColor" fillOpacity="0.45" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
        I · 00:00
      </text>
      <text x="276" y="56" fill="currentColor" fillOpacity="0.45" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
        II · SENKRONİZASYON
      </text>
      <text x="420" y="56" fill="currentColor" fillOpacity="0.45" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
        III · ENSEMBLE
      </text>
      <text x="28" y="368" fill="currentColor" fillOpacity="0.42" fontSize="9.5" fontFamily="IBM Plex Mono, monospace">
        ÇAĞDAŞ MÜZİK PLATFORMU · İSTANBUL · KURUMSAL ÇALIŞMA ALANI
      </text>
    </svg>
  );
}
