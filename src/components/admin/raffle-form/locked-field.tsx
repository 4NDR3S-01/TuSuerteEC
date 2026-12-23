/** Un dato que ya no se puede cambiar se lee como texto, con el motivo */
export function LockedField({ label, value, reason }: { label: string; value: string; reason: string }) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold">{label}</p>
      <p className="[overflow-wrap:anywhere]">{value}</p>
      <p className="text-xs text-[color:var(--muted-foreground)]">No se puede cambiar. {reason}</p>
    </div>
  );
}
