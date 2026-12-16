import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Watch", description: "Official event coverage, streams and VODs, linked to results and decklists." };

type Video = { id: string; title: string; published_at: string; kind: string; thumbnail_url: string | null; events: { slug: string; name: string } | null; video_channels: { name: string; is_official: boolean } | null };

export default async function Watch({ params, searchParams }: { params: Promise<{ game: string }>; searchParams: Promise<{ v?: string }> }) {
  const { game } = await params;
  const { v } = await searchParams;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("videos")
    .select("id, title, published_at, kind, thumbnail_url, events(slug, name), video_channels(name, is_official)")
    .eq("game_id", game).is("deleted_at", null).neq("kind", "short")
    .order("published_at", { ascending: false }).limit(60);
  const videos = (data ?? []) as unknown as Video[];
  const { data: channels } = await supabase.from("video_channels").select("name, url, is_official").eq("game_id", game).eq("is_active", true).order("is_official", { ascending: false });
  const playing = v && /^[\w-]{6,20}$/.test(v) ? (videos.find((x) => x.id === v) ?? { id: v, title: "", events: null } as Partial<Video>) : null;
  const coverage = videos.filter((x) => x.kind === "coverage");
  const other = videos.filter((x) => x.kind !== "coverage");

  const card = (x: Video) => (
    <Link key={x.id} href={`/${game}/watch?v=${x.id}`} className="video-card" scroll>
      <img src={x.thumbnail_url ?? `https://i.ytimg.com/vi/${x.id}/hqdefault.jpg`} alt="" loading="lazy" />
      <span className="video-title">{x.title}</span>
      <span className="meta">{x.published_at.slice(0, 10)}{x.video_channels?.is_official ? " · Official" : x.video_channels ? ` · ${x.video_channels.name}` : ""}</span>
    </Link>
  );

  return (
    <>
      <h1>Watch</h1>
      <p className="meta">Official coverage and videos. Coverage is linked to the event it comes from, so you can follow along with standings and decklists.</p>

      {playing && (
        <section className="player">
          <div className="player-frame">
            <iframe src={`https://www.youtube-nocookie.com/embed/${playing.id}?autoplay=1`} title={playing.title || "Video"} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
          </div>
          {playing.title && <h2 style={{ fontSize: 24 }}>{playing.title}</h2>}
          {playing.events && <p><Link href={`/${game}/events/${playing.events.slug}`} className="btn">Results and decklists: {playing.events.name}</Link></p>}
        </section>
      )}

      {coverage.length > 0 && (<><h2>Event coverage</h2><div className="video-grid">{coverage.map(card)}</div></>)}
      {other.length > 0 && (<><h2>Latest videos</h2><div className="video-grid">{other.map(card)}</div></>)}
      {!videos.length && <p className="meta">No videos yet.</p>}

      {channels?.length ? (
        <p className="meta">Channels: {channels.map((c, i) => <span key={c.url}>{i ? ", " : ""}<a href={c.url} rel="noopener" target="_blank">{c.name}</a>{c.is_official ? " (official)" : ""}</span>)}</p>
      ) : null}
    </>
  );
}
