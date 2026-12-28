"use client";
import Link from "@/components/Link";
import { useSearchParams } from "next/navigation";

export type PlayerVideo = { id: string; title: string; event: { slug: string; name: string } | null };

// The embed for /watch?v=ID. Reads the query in the browser so the page stays cached at the CDN.
export default function WatchPlayer({ game, videos }: { game: string; videos: PlayerVideo[] }) {
  const v = useSearchParams().get("v");
  if (!v || !/^[\w-]{6,20}$/.test(v)) return null;
  const playing = videos.find((x) => x.id === v) ?? { id: v, title: "", event: null };
  return (
    <section className="player">
      <div className="player-frame">
        <iframe key={playing.id} src={`https://www.youtube-nocookie.com/embed/${playing.id}?autoplay=1`} title={playing.title || "Video"} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
      </div>
      {playing.title && <h2 style={{ fontSize: 24 }}>{playing.title}</h2>}
      {playing.event && <p><Link href={`/${game}/events/${playing.event.slug}`} className="btn">Results and decklists: {playing.event.name}</Link></p>}
    </section>
  );
}

// Plays in place: updates ?v= with pushState (Next keeps useSearchParams in sync) instead of a server round trip.
export function VideoLink({ id, className, children }: { id: string; className?: string; children: React.ReactNode }) {
  return (
    <a href={`?v=${id}`} className={className} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      window.history.pushState(null, "", `?v=${id}`);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }}>{children}</a>
  );
}
