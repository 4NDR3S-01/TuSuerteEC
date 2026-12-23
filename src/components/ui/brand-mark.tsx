const STAR = 'M211.5 133 231 180.5l52 6.500-37.500 35 11.500 49.500-45.500-22-46 22 11.500-49.500-37.500-35 52-6.500Z';

/** El logo de TuSuerte: boleto con estrella y destello, trazado sobre `public/favicon.ico` */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="57 77 304 258" className={className} fill="currentColor" stroke="currentColor" strokeLinejoin="round" aria-hidden>
      <path fill="none" strokeWidth="18.5" d="M95 87.5h227.500a27.500 27.500 0 0 1 27.500 27.500v52.500a39.500 39.500 0 0 0 0 78.500v50.500a27.500 27.500 0 0 1-27.500 27.500H95a27.500 27.500 0 0 1-27.500-27.500V246a39.500 39.500 0 0 0 0-78.500V115A27.500 27.500 0 0 1 95 87.500Z" />
      <path strokeWidth="17" d={STAR} />
      <path strokeWidth="5" d="M294.5 120c3 13 5.500 16 17.500 19-12 3-14.500 7-17.500 19.500-3-12.500-5.500-16.500-17.500-19.500 12-3 14.500-6 17.500-19Z" />
    </svg>
  );
}
