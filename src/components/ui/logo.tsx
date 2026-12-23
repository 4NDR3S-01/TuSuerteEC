import Link from 'next/link';
import { BrandMark } from './brand-mark';

type LogoProps = {
  href?: string | null;
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  className?: string;
};

const sizes = {
  sm: { box: 'size-8', icon: 'w-6', text: 'text-base' },
  md: { box: 'size-10', icon: 'w-7.5', text: 'text-xl' },
  lg: { box: 'size-12', icon: 'w-9', text: 'text-2xl' },
};

/** Logo con el nombre. El ícono conserva su dorado sobre azul noche; el nombre toma el color del texto que lo rodea. */
export function Logo({ href = '/', size = 'md', showText = true, className = '' }: LogoProps) {
  const { box, icon, text } = sizes[size];
  const content = (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <span className={`flex ${box} shrink-0 items-center justify-center rounded-[28%] bg-[#0d1b45] text-[#f2c13f]`}>
        <BrandMark className={icon} />
      </span>
      {showText && <span className={`font-display font-extrabold tracking-tight ${text}`}>TuSuerte</span>}
    </span>
  );
  if (!href) return content;
  return <Link href={href} aria-label="TuSuerte, ir al inicio" className="inline-flex rounded-xl">{content}</Link>;
}
