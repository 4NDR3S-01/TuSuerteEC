/**
 * Direcciones anteriores de los paneles. Hay correos y avisos ya enviados que las usan:
 * no se deben quitar. Los parámetros (`?pago=…`) se conservan.
 */
const MOVED: Record<string, string> = {
  '/administrador/pagos': '/administrador/dinero/pagos',
  '/administrador/pagos/transacciones': '/administrador/dinero/pagos',
  '/administrador/pagos/metodos': '/administrador/ajustes/cobros',
  '/administrador/devoluciones': '/administrador/dinero/devoluciones',
  '/administrador/reportes': '/administrador/dinero/ingresos',
  '/administrador/usuarios': '/administrador/personas',
  '/administrador/personas/participantes': '/administrador/personas?estado=participantes',
  '/administrador/personas/equipo': '/administrador/personas?estado=equipo',
  '/administrador/ganadores': '/administrador/personas/ganadores',
  '/administrador/marketing': '/administrador/promocion/descuentos',
  '/administrador/planes': '/administrador/promocion/planes',
  '/administrador/eventos-vivo': '/administrador/sorteos/transmisiones',
  '/administrador/configuracion': '/administrador/ajustes/plazos',
  '/administrador/auditoria': '/administrador/ajustes/registro',
  '/administrador/cuenta': '/administrador/ajustes/cuenta',
  // Entrada de cada sección: su primera pestaña
  '/administrador/dinero': '/administrador/dinero/pagos',
  '/administrador/promocion': '/administrador/promocion/descuentos',
  '/administrador/ajustes': '/administrador/ajustes/plazos',
  '/staff/eventos-vivo': '/staff/sorteos/transmisiones',
  '/app/participaciones': '/app/boletos',
  '/app/settings': '/app/cuenta',
};

export const REDIRECTS: ReadonlyArray<{ source: string; destination: string; permanent: false }> = Object.entries(MOVED).map(
  ([source, destination]) => ({ source, destination, permanent: false }),
);
