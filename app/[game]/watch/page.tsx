import { Suspense } from "react";
import WatchPlayer, { VideoLink } from "@/components/WatchPlayer";
import { supabasePublic } from "@/lib/supabase/public";
import { fmtDate } from "@/lib/format";
import { must } from "@/lib/must";

export const revalidate = 3600; // 1 hour
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];
export const metadata = { title: "Coverage and VODs", description: "Official event coverage, streams and VODs, linked to the results and decklists from each event." };

type Video = { id: string; title: string; published_at: string; kind: string; thumbnail_url: string | null; events: { slug: string; name: string } | null; video_channels: { name: string; is_official: boolean } | null };

export default async function Watch({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = supabasePublic();
  const { data } = await must(supabase.from("videos")
    .select("id, title, published_at, kind, thumbnail_url, events(slug, name), video_channels(name, is_official)")
    .eq("game_id", game).is("deleted_at", null).neq("kind", "short")
    .order("published_at", { ascending: false }).limit(60), "videos");
  const videos = (data ?? []) as unknown as Video[];
  const { data: channels } = await supabase.from("video_channels").select("name, url, is_official").eq("game_id", game).eq("is_active", true).order("is_official", { ascending: false });
  const coverage = videos.filter((x) => x.kind === "coverage");
  const other = videos.filter((x) => x.kind !== "coverage");

  const card = (x: Video) => (
    <VideoLink key={x.id} id={x.id} className="video-card">
      <img src={x.thumbnail_url ?? `https://i.ytimg.com/vi/${x.id}/hqdefault.jpg`} alt="" loading="lazy" />
      <span className="video-title">{x.title}</span>
      <span className="meta">{fmtDate(x.published_at)}{x.video_channels?.is_official ? " · Official" : x.video_channels ? ` · ${x.video_channels.name}` : ""}</span>
    </VideoLink>
  );

  return (
    <>
      <h1>Watch</h1>

      <Suspense fallback={null}>
        <WatchPlayer game={game} videos={videos.map((x) => ({ id: x.id, title: x.title, event: x.events }))} />
      </Suspense>

      {coverage.length > 0 && (<><h2>Event coverage</h2><div className="video-grid">{coverage.map(card)}</div></>)}
      {other.length > 0 && (<><h2>Latest videos</h2><div className="video-grid">{other.map(card)}</div></>)}
      {!videos.length && <p className="meta">No videos yet.</p>}

      {channels?.length ? (
        <p className="meta">Channels: {channels.map((c, i) => <span key={c.url}>{i ? ", " : ""}<a href={c.url} rel="noopener" target="_blank">{c.name}</a>{c.is_official ? " (official)" : ""}</span>)}</p>
      ) : null}
    </>
  );
}
