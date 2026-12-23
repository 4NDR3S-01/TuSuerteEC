import { LiveCountdown } from "./live-countdown";

type LiveEvent = {
  id: string;
  title: string;
  description: string | null;
  start_at: string;
  stream_url: string | null;
  status: string;
  countdown_start_at: string | null;
};

/** Aviso del próximo evento en vivo, sobre la cabecera. Sin evento configurado no muestra nada. */
export function AnnouncementBar({ event }: { event: LiveEvent | null }) {
  if (!event) return null;
  return (
    <div data-announcement-bar className="bg-[#0d1b45] text-sm text-white">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-1 px-4 py-2 sm:px-8">
        <p className="min-w-0">
          <strong>{event.title}</strong>
          {event.description && <span className="ml-3 text-[#cddbff]">{event.description}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-x-6">
          <LiveCountdown event={event} />
          {event.stream_url && (
            <a href={event.stream_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-bold underline underline-offset-4">Ver transmisión</a>
          )}
        </div>
      </div>
    </div>
  );
}
