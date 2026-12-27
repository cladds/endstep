// Prints the season Top 20 (same formula as the site). Second line is the slug list for FROZEN in lib/top20.ts.
// node --experimental-strip-types --no-warnings scripts/top20-rank.ts 2026 0
import { rankSeason, caseFor } from "../lib/top20.ts";
import { plain } from "../lib/story.ts";
const U = "https://obvrbaratzkcctwjnoop.supabase.co/rest/v1", K = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp";
const TIERS = ["world_championship", "pro_tour", "nationals", "calling", "battle_hardened", "showdown"];
const year = Number(process.argv[2] ?? 2025);
async function get(path: string) {
  const out: any[] = [];
  for (let off = 0; ; off += 1000) {
    const r = await fetch(`${U}/${path}`, { headers: { apikey: K, Authorization: `Bearer ${K}`, Range: `${off}-${off + 999}` } });
    const d = await r.json(); if (!Array.isArray(d)) throw new Error(JSON.stringify(d));
    out.push(...d); if (d.length < 1000) return out;
  }
}
const from = `${year}-01-01`, to = `${year}-12-31`, tl = `(${TIERS.join(",")})`;
const ev = await get(`events?select=id,slug,name,start_date,tier,player_count&game_id=eq.fab&deleted_at=is.null&tier=in.${tl}&start_date=gte.${from}&start_date=lte.${to}&order=id`);
const byId = new Map(ev.map((e: any) => [e.id, e]));
const evIds = ev.map((e: any) => e.id); const rs: any[] = [];
for (let i = 0; i < evIds.length; i += 60) rs.push(...await get(`results?select=placement,event_id,players(id,slug,name,country),archetypes(slug,name)&deleted_at=is.null&placement=lte.32&event_id=in.(${evIds.slice(i, i + 60).join(",")})&order=id`));
const results = rs.filter((r: any) => r.players && byId.has(r.event_id)).map((r: any) => ({ placement: r.placement, player: r.players, hero: r.archetypes, event: byId.get(r.event_id) }));
const pool = rankSeason({ results, tiers: TIERS, n: 45 }).map((r) => r.player.id);
const ids = pool.join(",");
const mainIds = ev.filter((e: any) => !/\(|road to nationals/i.test(e.name)).map((e: any) => e.id); const ms: any[] = []; const t0 = Date.now();
for (const col of ["player_a", "player_b"]) for (let i = 0; i < mainIds.length; i += 60) ms.push(...await get(`matches?select=id,player_a,player_b,winner,stage&deleted_at=is.null&player_b=not.is.null&${col}=in.(${ids})&event_id=in.(${mainIds.slice(i, i + 60).join(",")})&order=id`));
const seen = new Set(); const matches = ms.filter((m: any) => !seen.has(m.id) && seen.add(m.id)); console.log("matches ms", Date.now() - t0);
const hist = await get(`rating_history?select=player_id,rating,played_on&game_id=eq.fab&player_id=in.(${ids})&played_on=gte.${from}&played_on=lte.${to}&order=played_on,player_id`);
const ratings = new Map(hist.map((h: any) => [h.player_id, Number(h.rating)]));
const ranked = rankSeason({ results, tiers: TIERS, matches, ratings });
console.log(`events ${ev.length} results ${rs.length} matches ${matches.length}`);
console.log(JSON.stringify(ranked.map((r) => r.player.slug)));
for (const r of ranked) console.log(`${r.rank}. ${r.player.name} ${r.player.country} total ${r.total} (fin ${r.finishPts} m ${r.matchPts} r ${r.ratingPts}) tops ${r.tops} wins ${r.wins} ${r.matches.w}-${r.matches.l} best ${r.best?.placement} ${r.best?.event.name}`);
for (const r of ranked.slice(0, Number(process.argv[3] ?? 5))) console.log(`\n#${r.rank} ${plain(caseFor(r, "fab", year))}`);
