// Attach full card lists from fabtcg.com deck pages to existing results, as endstep-bot revisions.
//
//   node --experimental-strip-types scripts/import/fabtcg-decks.ts <decks.json> <out.sql>
//
// decks.json: [{ "u": "<deck slug>", "s": [["Pitch 1", [[3, "Card Name (red)", "AMO007"], ...]], ...] }]
// Results are matched on source_key fabtcg:deck:<slug>. Cards are matched on name and pitch.
import { readFileSync, writeFileSync } from "node:fs";
import { normalise } from "../../lib/import/core.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
const PITCH: Record<string, number> = { red: 1, yellow: 2, yel: 2, blue: 3, blu: 3 };

async function api<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${SUPABASE}/rest/v1/${path}`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const page = (await r.json()) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

async function main() {
  const [input, outFile] = process.argv.slice(2);
  if (!input || !outFile) throw new Error("usage: fabtcg-decks.ts <decks.json> <out.sql>");
  const decks: { u: string; s: [string, [number, string, string | null][]][] }[] = JSON.parse(readFileSync(input, "utf8"));

  const cards = await api<{ id: string; name: string; pitch: number | null }>("cards?select=id,name,pitch&game_id=eq.fab");
  const cardKey = (name: string, pitch: number | null) => `${normalise(name)}|${pitch ?? ""}`;
  const byKey = new Map(cards.map((c) => [cardKey(c.name, c.pitch), c.id]));
  const byName = new Map(cards.map((c) => [normalise(c.name), c.id])); // fallback for cards printed in one pitch

  const results = await api<Record<string, unknown>>("results?select=*&source_key=like.fabtcg:deck:*&deleted_at=is.null");
  const bySource = new Map(results.map((r) => [r.source_key as string, r]));

  const unmatchedCards = new Map<string, number>();
  let attached = 0, noResult = 0, empty = 0;
  const values: string[] = [];

  for (const d of decks) {
    const r = bySource.get(`fabtcg:deck:${d.u}`);
    if (!r) { noResult++; continue; }
    const sections = d.s.filter(([, cs]) => cs.length).map(([section, cs]) => ({
      section,
      cards: cs.map(([qty, rawIn, printing]) => {
        // the collector lost backslashes in unicode escapes ("Tru014dpal") and split cards use "||"
        const raw = rawIn.replace(/u([0-9a-f]{4})/gi, (all, h) => (parseInt(h, 16) >= 0x80 ? String.fromCharCode(parseInt(h, 16)) : all)).replace(/\|\|/g, " // ");
        const m = raw.match(/^(.*?)\s*\((red|yellow|yel|blue|blu)\)$/i);
        const name = m ? m[1] : raw;
        // show the full pitch word on the site
        const label = m ? `${m[1]} (${({ yel: "yellow", blu: "blue" } as Record<string, string>)[m[2].toLowerCase()] ?? m[2].toLowerCase()})` : raw;
        const id = byKey.get(cardKey(name, m ? PITCH[m[2].toLowerCase()] : null)) ?? byName.get(normalise(name)) ?? null;
        if (!id) unmatchedCards.set(raw, (unmatchedCards.get(raw) ?? 0) + 1);
        return { qty, name: label, card_id: id, printing };
      }),
    }));
    if (!sections.length) { empty++; continue; }
    const { created_at: _c, updated_at: _u, ...row } = r;
    const data = { ...row, deck: sections };
    values.push(`('result', '${r.id}', '${JSON.stringify(data).replace(/'/g, "''")}'::jsonb, 'Import: full decklist', '${String(r.decklist_url ?? "").replace(/'/g, "''")}', '${BOT}')`);
    attached++;
  }

  // batches of 500 so a single statement stays a sensible size
  const chunks: string[] = [];
  for (let i = 0; i < values.length; i += 500) chunks.push(values.slice(i, i + 500).join(",\n"));
  writeFileSync(outFile, `begin;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
${chunks.map((c) => `insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n${c};`).join("\n")}
commit;
`);
  const top = [...unmatchedCards.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20);
  console.log(JSON.stringify({ decks: decks.length, attached, no_matching_result: noResult, empty, unmatched_card_names: unmatchedCards.size, top_unmatched: top }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
