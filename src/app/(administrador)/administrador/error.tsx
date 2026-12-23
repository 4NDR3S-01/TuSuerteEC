'use client';

import { PanelError } from '@/components/ops/panel-error';

export default function ErrorPage(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <PanelError {...props} home="/administrador" homeLabel="Ir a Hoy" />;
}
