import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";
import { loadPostEvent, longPost, shortPost } from "@/lib/announce";
import { StaffOnly, PostBox } from "./ShareKit";
import { must } from "@/lib/must";

// Ready-to-paste result posts for staff: X/Bluesky (280 characters) and Reddit/Discord, plus the
// top 8 image. Nothing is posted from here. Same text the results-announce job builds.
export const revalidate = 604800; // 7 days: these change only when a new event lands; edits purge straight away (lib/purge.ts)
export const generateStaticParams = async () => [];
export const metadata = { title: "Share results", robots: { index: false, follow: false } };

type Params = Promise<{ game: string; slug: string }>;

export default async function SharePage({ params }: { params: Params }) {
  const { game, slug } = await params;
  const db = supabasePublic();
  const { data: e } = await must(db.from("events").select("id, name").eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle(), "event");
  if (!e) notFound();
  const d = await loadPostEvent(db, e.id);
  const page = `/${game}/events/${slug}`;

  return (
    <div>
      <h1>Share: {e.name}</h1>
      <p className="meta"><Link href={page}>Back to the event</Link></p>
      <StaffOnly>
        {d ? (
          <>
            <PostBox label="X / Bluesky" text={shortPost(d)} max={280} />
            <PostBox label="Reddit / Discord" text={longPost(d)} />
            <div className="panel">
              <p><strong>Top 8 image</strong> <span className="meta">1080 x 1080</span></p>
              <p><a className="btn" href={`${page}/top8.png`} download={`${slug}-top8.png`}>Download image</a></p>
              <img src={`${page}/top8.png`} alt={`${e.name} top 8`} width={360} height={360} style={{ maxWidth: "100%", height: "auto", borderRadius: 8 }} />
            </div>
          </>
        ) : (
          <p className="meta">No winner recorded yet, so there's nothing to post.</p>
        )}
      </StaffOnly>
    </div>
  );
}
