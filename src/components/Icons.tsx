type P = { className?: string; size?: number };

/** Original sphere mark: a disc with a crossed negative-space "X". */
export const Mark = ({ className, size = 22 }: P) => (
  <svg className={className} width={size} height={size} viewBox="0 0 32 32" aria-hidden>
    <defs>
      <mask id="mark-cut">
        <rect width="32" height="32" fill="#fff" />
        <path d="M9.5 8.5c3.2 1.2 5.2 4.8 6.5 7.5 1.3-2.7 3.3-6.3 6.5-7.5" fill="none" stroke="#000" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M9.5 23.5c3.2-1.2 5.2-4.8 6.5-7.5 1.3 2.7 3.3 6.3 6.5 7.5" fill="none" stroke="#000" strokeWidth="2.4" strokeLinecap="round" />
      </mask>
    </defs>
    <circle cx="16" cy="16" r="14.5" fill="currentColor" mask="url(#mark-cut)" />
  </svg>
);

export const Bag = ({ className, size = 18 }: P) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M6.5 8h11a1.5 1.5 0 0 1 1.5 1.5v8A2.5 2.5 0 0 1 16.5 20h-9A2.5 2.5 0 0 1 5 17.5v-8A1.5 1.5 0 0 1 6.5 8Z" />
    <path d="M9 8V7a3 3 0 0 1 6 0v1" />
  </svg>
);

export const Play = ({ className, size = 18 }: P) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M8 5.6v12.8a.8.8 0 0 0 1.2.7l10.4-6.4a.8.8 0 0 0 0-1.4L9.2 4.9A.8.8 0 0 0 8 5.6Z" />
  </svg>
);

export const Stop = ({ className, size = 18 }: P) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
  </svg>
);

export const Arrow = ({ className, size = 14 }: P) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 12h15M13 6l6 6-6 6" />
  </svg>
);

export const Close = ({ className, size = 16 }: P) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);

export const Check = ({ className, size = 18 }: P) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
