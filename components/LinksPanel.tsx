import { supabaseServer } from "@/lib/supabase/server";

const LABELS: Record<string, string> = {
  official: "Official coverage",
  fabrary: "Fabrary",
  talishar: "Talishar",
  vod: "VOD",
  youtube: "YouTube",
  twitch: "Twitch",
  x: "X",
  fabtcgmeta: "fabtcgmeta",
  instagram: "Instagram",
  tiktok: "TikTok",
  discord: "Discord",
  website: "Website",
};

export default async function LinksPanel({ kind, id }: { kind: string; id: string }) {
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("links")
    .select("id, kind, url, label")
    .eq("entity_kind", kind)
    .eq("entity_id", id)
    .is("deleted_at", null);

  return (
    <aside className="panel">
      <h3>Links</h3>
      {data?.length ? (
        <ul>
          {data.map((l) => (
            <li key={l.id}>
              <a href={l.url} target="_blank" rel="noopener nofollow">
                {l.label || LABELS[l.kind] || l.kind}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="meta">No links yet.</p>
      )}
      <p className="meta"><a href={`/edit/link/new?entity_kind=${kind}&entity_id=${id}`}>+ Add a link</a></p>
    </aside>
  );
}
