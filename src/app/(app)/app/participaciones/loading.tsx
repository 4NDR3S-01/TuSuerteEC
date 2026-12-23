export default function ParticipationsLoading() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-6" aria-busy="true">
      <p role="status" className="sr-only">Cargando tus participaciones</p>
      {['h-16', 'h-11 w-64', 'h-72', 'h-72'].map((size, index) => <div key={index} className={`${size} rounded-xl bg-[color:var(--muted)] motion-safe:animate-pulse`} />)}
    </div>
  );
}
