import { ChevronDown } from 'lucide-react';

type FaqAccordionProps = {
  items: ReadonlyArray<{ question: string; answer: string }>;
};

/** Preguntas frecuentes con <details> nativo: accesible por teclado y sin JavaScript */
export function FaqAccordion({ items }: FaqAccordionProps) {
  return (
    <div className="divide-y divide-[color:var(--border-strong)] border-y border-[color:var(--border-strong)]">
      {items.map((item) => (
        <details key={item.question} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left text-lg font-bold hover:underline [&::-webkit-details-marker]:hidden">
            {item.question}
            <ChevronDown className="size-5 shrink-0 text-[color:var(--muted-foreground)] transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <p className="max-w-[68ch] pb-6 leading-relaxed text-[color:var(--muted-foreground)]">{item.answer}</p>
        </details>
      ))}
    </div>
  );
}
