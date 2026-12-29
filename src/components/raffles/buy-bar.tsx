'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

/**
 * En el celular, el precio y el camino a la compra siguen a la vista hasta llegar al panel `targetId`.
 * Va al final de su contenedor, pegada al borde de abajo de la pantalla: al terminar la página descansa después del contenido y no tapa nada.
 */
export function BuyBar({ targetId, price, label }: { targetId: string; price: string; label: string }) {
  const [arrived, setArrived] = useState(false);

  useEffect(() => {
    const target = document.getElementById(targetId);
    if (!target) return;
    // Con el panel recién asomado su botón todavía no se ve
    const watch = new IntersectionObserver(([entry]) => setArrived(entry.intersectionRatio >= 0.6), { threshold: 0.6 });
    watch.observe(target);
    return () => watch.disconnect();
  }, [targetId]);

  return (
    <div className="buy-bar" data-arrived={arrived || undefined}>
      <p className="buy-bar-price"><span className="ticket-number">{price}</span> cada boleto</p>
      {/* El foco sigue a la persona hasta el panel: la barra se esconde al llegar */}
      <Link href={`#${targetId}`} className="buy-bar-action" onClick={() => document.getElementById(targetId)?.focus({ preventScroll: true })}>{label}</Link>
    </div>
  );
}
