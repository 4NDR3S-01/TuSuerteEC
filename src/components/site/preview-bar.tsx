/** Aviso fijo mientras se ven los borradores. Enlace normal: la salida cambia la página entera. */
export function PreviewBar() {
  return (
    <div className="fixed inset-x-0 bottom-0 z-50 flex flex-wrap items-center justify-center gap-x-6 bg-[#0d1b45] px-4 py-1 text-sm text-white" role="status">
      <strong>Estás viendo el borrador</strong>
      <a href="/api/sitio/vista-previa?salir=1" className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">Ver lo publicado</a>
    </div>
  );
}
