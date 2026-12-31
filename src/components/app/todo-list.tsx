'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Todo } from '../../lib/queries/participations';
import { ButtonLink } from '../ui/kit';

const ACTIONS: Record<Todo['kind'], string> = { prize: 'Aceptar', purchase: 'Continuar', refund: 'Dar mi cuenta', payment: 'Ver y corregir' };

/** Tareas pendientes, en filas con su botón */
export function TodoList({ todos }: { todos: Todo[] }) {
  if (todos.length === 0) return null;
  return (
    <section aria-label="Por resolver">
      <ul className="divide-y divide-[color:var(--warning)]/30 rounded-2xl border border-[color:var(--warning)]/50 bg-[color:var(--warning-soft)] px-5">
        {todos.map((todo, index) => (
          <li key={todo.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <h2 className="font-bold">{todo.title}</h2>
              <p className="text-sm">{todo.detail}</p>
            </div>
            <ButtonLink href={todo.href} variant={index === 0 ? 'primary' : 'secondary'} className="shrink-0">{ACTIONS[todo.kind]}</ButtonLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Franja en las demás páginas: solo premio o cuenta bancaria, que no pueden esperar */
export function TodoStrip({ todos }: { todos: Todo[] }) {
  const pathname = usePathname();
  const urgent = todos.filter((todo) => todo.kind !== 'payment');
  // Inicio y Pagos ya muestran la lista completa
  if (pathname === '/app' || pathname === '/app/pagos' || urgent.length === 0 || urgent.some((todo) => todo.href === pathname)) return null;
  const [first] = urgent;
  return (
    <aside aria-label="Pendiente" className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-l-4 border-[color:var(--warning)] bg-[color:var(--muted)] px-4 py-2 text-sm">
      <p className="min-w-0 py-1 [overflow-wrap:anywhere]"><strong>{first.title}.</strong> {first.deadline ? first.detail : ''}{urgent.length > 1 && ` Tienes ${urgent.length} pendientes.`}</p>
      <Link href={urgent.length > 1 ? '/app' : first.href} className="inline-flex min-h-11 items-center font-semibold underline">{urgent.length > 1 ? 'Ver pendientes' : ACTIONS[first.kind]}</Link>
    </aside>
  );
}
