import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { isStaff } from "@/lib/staff";
import { supabaseServer } from "@/lib/supabase/server";
import { purgeEntity } from "@/lib/purge";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review queue", robots: { index: false } };

async function review(id: number, status: "approved" | "rejected") {
  "use server";
  if (!(await isStaff())) throw new Error("Only moderators can review edits.");
  const supabase = await supabaseServer();
  const { error } = await supabase.from("revisions").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
  if (status === "approved") {
    const { data: rev } = await supabase.from("revisions").select("entity_kind, data").eq("id", id).maybeSingle();
    if (rev) await purgeEntity(supabase, rev.entity_kind, rev.data ?? {});
  }
  revalidatePath("/moderation");
}

async function decide(id: string, decision: "approved" | "rejected", form: FormData) {
  "use server";
  if (!(await isStaff())) throw new Error("Only moderators can decide claims.");
  const supabase = await supabaseServer();
  const reason = String(form.get("reason") ?? "").trim().slice(0, 500) || null;
  const { error } = await supabase.rpc("decide_claim", { p_claim: id, p_decision: decision, p_reason: reason });
  if (error) throw new Error(error.message);
  // the player page shows the verified tick once a claim is approved
  const { data: c } = await supabase.from("player_claims").select("players(slug)").eq("id", id).maybeSingle();
  const slug = (c as any)?.players?.slug;
  if (slug) revalidatePath(`/players/${slug}`);
  revalidatePath("/moderation");
}

// Look for the claim code on a public page. Only well-known hosts, short timeout. Many profile
// pages render with JavaScript, so "not found" means check by hand, not "fake".
const CHECK_HOSTS = /(^|\.)(x\.com|twitter\.com|bsky\.app|youtube\.com|twitch\.tv|fabrary\.net|instagram\.com|tiktok\.com)$/;
async function codeOnPage(url: string | undefined, code: string): Promise<"found" | "not found" | "not checked"> {
  if (!url) return "not checked";
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !CHECK_HOSTS.test(u.hostname)) return "not checked";
    const res = await fetch(u, { signal: AbortSignal.timeout(5000), headers: { "User-Agent": "EndstepClaimCheck/1.0 (+https://endstep.wiki/about)" }, redirect: "follow" });
    return (await res.text()).toUpperCase().includes(code.toUpperCase()) ? "found" : "not found";
  } catch {
    return "not checked";
  }
}

export default async function Moderation() {
  if (!(await isStaff())) notFound();
  const supabase = await supabaseServer();
  const { data: pending } = await supabase
    .from("revisions")
    .select("id, entity_kind, entity_id, data, summary, source_url, created_at, profiles!revisions_author_id_fkey(username)")
    .eq("status", "pending")
    .order("created_at")
    .limit(50);

  const { data: claims } = await supabase
    .from("player_claims")
    .select("id, code, methods, evidence, created_at, players(slug, name, gem_id, country), profiles!player_claims_profile_id_fkey(username, discord_id)")
    .eq("status", "pending")
    .order("created_at")
    .limit(20);
  const claimRows = await Promise.all((claims ?? []).map(async (c: any) => ({
    ...c,
    social: await codeOnPage(c.evidence?.social_url, c.code),
    fabrary: await codeOnPage(c.evidence?.fabrary_url, c.code),
    shot: c.evidence?.screenshot ? (await supabase.storage.from("claim-evidence").createSignedUrl(c.evidence.screenshot, 600)).data?.signedUrl : null,
  })));

  return (
    <>
      <h1>Profile claims</h1>
      <p className="meta">Approve with one strong proof (code found on their profile or deck, or an official screenshot with the code on paper), or two weaker ones. See docs/PROFILES.md.</p>
      {claimRows.map((c: any) => (
        <section className="panel" key={c.id}>
          <p>
            <strong>{c.profiles?.username}</strong> <span className="meta">(Discord ID {c.profiles?.discord_id ?? "unknown"})</span> claims{" "}
            <a href={`/players/${c.players?.slug}`} target="_blank">{c.players?.name}</a>
            {c.players?.gem_id && <span className="meta"> · GEM ID on file {c.players.gem_id}</span>}
            <span className="meta"> · code {c.code} · {fmtDate(c.created_at)}</span>
          </p>
          <ul>
            {c.evidence?.social_url && <li>Profile: <a href={c.evidence.social_url} target="_blank" rel="noopener nofollow">{c.evidence.social_url}</a> <span className="tag">code {c.social}</span></li>}
            {c.evidence?.fabrary_url && <li>Fabrary: <a href={c.evidence.fabrary_url} target="_blank" rel="noopener nofollow">{c.evidence.fabrary_url}</a> <span className="tag">code {c.fabrary}</span></li>}
            {c.shot && <li>Screenshot (link valid 10 minutes):<br /><a href={c.shot} target="_blank"><img src={c.shot} alt="Claim evidence" style={{ maxWidth: "100%", maxHeight: 360, marginTop: 6 }} /></a></li>}
            {c.evidence?.knowledge && <li>Knows: {c.evidence.knowledge}</li>}
            {c.evidence?.vouch && <li>Vouch: {c.evidence.vouch}</li>}
            {c.evidence?.note && <li>Note: {c.evidence.note}</li>}
          </ul>
          <form style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input name="reason" placeholder="Reason (shown to the claimant if rejected)" style={{ flex: 1, minWidth: 220 }} />
            <button formAction={decide.bind(null, c.id, "approved")}>Approve</button>
            <button className="secondary" formAction={decide.bind(null, c.id, "rejected")}>Reject</button>
          </form>
        </section>
      ))}
      {!claimRows.length && <p className="meta">No claims waiting.</p>}

      <h1>Review queue</h1>
      <p className="meta">Edits from editors with fewer than 10 accepted edits wait here until a moderator approves or rejects them.</p>
      {pending?.map((r: any) => (
        <section className="panel" key={r.id}>
          <p>
            <span className="tag">{r.entity_kind}</span> {r.summary ?? "(no summary)"}{" "}
            <span className="meta">by {r.profiles?.username}</span>
          </p>
          {r.source_url && <p className="meta">Source: <a href={r.source_url} target="_blank" rel="noopener nofollow">{r.source_url}</a></p>}
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{JSON.stringify(r.data, null, 2)}</pre>
          <form style={{ display: "flex", gap: 8 }}>
            <button formAction={review.bind(null, r.id, "approved")}>Approve</button>
            <button className="secondary" formAction={review.bind(null, r.id, "rejected")}>Reject</button>
          </form>
        </section>
      ))}
      {!pending?.length && <p className="meta">Nothing waiting.</p>}
    </>
  );
}
