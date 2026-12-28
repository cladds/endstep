import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { must } from "@/lib/must";

export const dynamic = "force-dynamic";
export const metadata = { title: "Claim your profile", robots: { index: false } };

type Params = Promise<{ slug: string }>;
const MAX_BYTES = 5 * 1024 * 1024;

async function submit(playerId: string, slug: string, form: FormData) {
  "use server";
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/players/${slug}/claim`);

  const str = (k: string) => String(form.get(k) ?? "").trim().slice(0, 1000);
  const url = (k: string) => { const v = str(k); return /^https:\/\/\S+$/.test(v) ? v : ""; };
  const evidence: Record<string, string> = {};
  const methods: string[] = [];

  if (url("social_url")) { methods.push("social_code"); evidence.social_url = url("social_url"); }
  if (url("fabrary_url")) { methods.push("fabrary_code"); evidence.fabrary_url = url("fabrary_url"); }
  if (str("knowledge")) { methods.push("knowledge"); evidence.knowledge = str("knowledge"); }
  if (str("vouch")) { methods.push("vouch"); evidence.vouch = str("vouch"); }
  if (str("note")) evidence.note = str("note");

  const file = form.get("screenshot");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_BYTES || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      redirect(`/players/${slug}/claim?error=${encodeURIComponent("Screenshots must be PNG, JPEG or WebP, up to 5 MB.")}`);
    }
    const path = `${user.id}/${playerId}-${Date.now()}.${file.type.split("/")[1]}`;
    const { error } = await supabase.storage.from("claim-evidence").upload(path, file, { contentType: file.type });
    if (error) redirect(`/players/${slug}/claim?error=${encodeURIComponent(`Upload failed: ${error.message}`)}`);
    methods.push("official_screenshot");
    evidence.screenshot = path;
  }

  const { error } = await supabase.rpc("submit_claim", { p_player: playerId, p_methods: methods, p_evidence: evidence });
  if (error) redirect(`/players/${slug}/claim?error=${encodeURIComponent(error.message)}`);
  redirect(`/players/${slug}?claim=sent`);
}

export default async function Claim({ params, searchParams }: { params: Params; searchParams: Promise<{ error?: string }> }) {
  const { slug } = await params;
  const { error } = await searchParams;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/players/${slug}/claim`);

  const { data: p } = await must(supabase.from("players").select("id, slug, name, gem_id, claimed_by").eq("slug", slug).is("deleted_at", null).maybeSingle(), "player");
  if (!p) notFound();
  const { data: games } = await supabase.from("results").select("events!inner(game_id)").eq("player_id", p.id).is("deleted_at", null).limit(500);
  const played = new Set((games ?? []).map((g: any) => g.events.game_id));
  const { data: code } = await supabase.rpc("claim_code", { p_player: p.id });
  const { data: lastRejected } = await supabase.from("player_claims").select("reason").eq("profile_id", user.id).eq("player_id", p.id).eq("status", "rejected").order("decided_at", { ascending: false }).limit(1).maybeSingle();
  const { data: mine } = await supabase.from("player_claims").select("status, player_id, players(slug, name)").eq("profile_id", user.id).in("status", ["pending", "approved"]).maybeSingle();

  if (p.claimed_by) {
    return (
      <section className="panel" style={{ maxWidth: 640 }}>
        <h1>{p.name} is already claimed</h1>
        <p>{p.claimed_by === user.id ? "This is your profile." : "Someone has verified this profile. If it is really you, tell a mod in #reports on the Endstep Discord."}</p>
        <p><Link href={`/players/${p.slug}`}>Back to the profile</Link></p>
      </section>
    );
  }
  if (mine) {
    const other: any = mine.players;
    return (
      <section className="panel" style={{ maxWidth: 640 }}>
        <h1>You already have a claim</h1>
        <p>Your account has a {mine.status} claim on <Link href={`/players/${other?.slug}`}>{other?.name}</Link>. Each account can claim one player page.</p>
      </section>
    );
  }

  return (
    <div style={{ maxWidth: 720 }}>
      <p className="kicker">Claim your profile</p>
      <h1>Is {p.name} you?</h1>
      <p>
        Claim this page to get a verified tick, edit your own bio, photo and socials, and get the Verified Player role on the Endstep Discord.
        A moderator checks every claim, usually within a few days.
      </p>
      {lastRejected && <p className="panel">Your last claim on this profile wasn&apos;t approved{lastRejected.reason ? `: ${lastRejected.reason}` : "."} You can try again with stronger proof.</p>}
      {error && <p className="panel" role="alert"><strong>Could not send your claim:</strong> {error}</p>}

      <section className="panel">
        <h2>Your code</h2>
        <p style={{ fontSize: 28, fontFamily: "var(--display)", letterSpacing: 1 }}>{code}</p>
        <p className="meta">Use this code in the proof below. It only works for your account and this player.</p>
      </section>

      <form action={submit.bind(null, p.id, p.slug)} className="panel" encType="multipart/form-data">
        <h2>Prove it&apos;s you</h2>
        <p className="meta">Give one strong proof (the first three), or two of the others. Fill in what you can.</p>

        <label><strong>Code in a profile you control</strong><br />
          <span className="meta">Put the code in the bio of your X, Bluesky, YouTube or Twitch, ideally one already linked on your player page. Paste the link here. Remove the code once you&apos;re verified.</span><br />
          <input type="url" name="social_url" placeholder="https://" style={{ width: "100%" }} />
        </label>

        {played.has("fab") && (
          <label><strong>Code in a Fabrary deck</strong><br />
            <span className="meta">Put the code in the name or notes of one of your public Fabrary decks and paste its link.</span><br />
            <input type="url" name="fabrary_url" placeholder="https://fabrary.net/decks/" style={{ width: "100%" }} />
          </label>
        )}

        <label><strong>Screenshot of your official player account</strong><br />
          <span className="meta">
            {played.has("fab") && "Flesh and Blood: your GEM profile showing your name and GEM ID. "}
            {played.has("ptcg") && "Pokémon: your Play! Pokémon profile showing your name and player ID. "}
            Write the code on paper and have it in the photo. Crop out anything else you like. Only moderators see it, and it&apos;s deleted 30 days after we decide.
          </span><br />
          <input type="file" name="screenshot" accept="image/png,image/jpeg,image/webp" />
        </label>

        <label><strong>Something only you would know</strong><br />
          <span className="meta">From one of your events: your table number, your round 1 opponent, or a card in your list we don&apos;t show.</span><br />
          <textarea name="knowledge" rows={3} style={{ width: "100%" }} />
        </label>

        <label><strong>Someone who can vouch for you</strong><br />
          <span className="meta">A judge, TO or verified player who knows you, with their Discord name.</span><br />
          <input type="text" name="vouch" style={{ width: "100%" }} />
        </label>

        <label><strong>Anything else for the moderator</strong> <span className="meta">(optional)</span><br />
          <textarea name="note" rows={2} style={{ width: "100%" }} />
        </label>

        <p><button type="submit">Send claim</button></p>
        <p className="meta">False claims get the account banned from claiming. Questions: #reports on the Endstep Discord.</p>
      </form>
    </div>
  );
}
