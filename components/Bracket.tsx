import Link from "@/components/Link";
import HeroFace, { type FaceHero } from "@/components/HeroFace";
import Flag from "@/components/Flag";
import { matchWinner, type MatchBracket, type PlacingGroup, type CutMatch } from "@/lib/bracket";
import { placementLabel } from "@/lib/types";

type Person = { slug: string; name: string; country?: string | null } | null;
type Arch = { id?: string; slug: string; name: string } | null;
export type CutRow = CutMatch & { archetype_a: string | null; archetype_b: string | null; pa: Person; pb: Person; ha: Arch; hb: Arch };
export type PlaceRow = { id: string; placement: number | null; placement_label: string | null; archetype_id: string | null; players: Person; archetypes: Arch };

// Top cut as a bracket. With top-cut matches: a single-elimination tree, winner rows in ink, the
// champion in yellow. Without: the top 8 grouped by the round each player went out in, from the
// placings only (no pairings or scores made up). Stacks into lists on narrow screens.
export default function Bracket({ game, matches, placings, faces }: {
  game: string; matches: MatchBracket<CutRow> | null; placings: PlacingGroup<PlaceRow>[]; faces: Map<string, FaceHero>;
}) {
  const face = (id: string | null | undefined, a: Arch): FaceHero | null => (id && faces.get(id)) || a;
  const slot = (key: string, p: Person, a: Arch, archId: string | null, cls: string, right: React.ReactNode) => (
    <div key={key} className={`br-slot ${cls}`}>
      <HeroFace hero={face(archId, a)} size={20} />
      <span className="br-who">
        {p ? <Link href={`/players/${p.slug}`}>{p.name}</Link> : <span className="meta">Unknown</span>}
        <Flag code={p?.country} size={14} />
        {a && <Link className="br-hero" href={`/${game}/archetypes/${a.slug}`}>{a.name}</Link>}
      </span>
      <span className="br-score">{right}</span>
    </div>
  );

  if (matches) {
    const last = matches.rounds.length - 1;
    return (
      <div className={`bracket ${matches.tree ? "tree" : "flat"}`}>
        {matches.rounds.map((r, ri) => (
          <section key={r.label} className="br-round">
            <h3 className="br-label">{r.label}</h3>
            <div className="br-col">
              {pairs(r.matches, matches.tree && ri < last).map((group, gi) => (
                <div key={gi} className={group.length === 2 ? "br-pair" : "br-single"}>
                  {group.map((m) => {
                    const w = matchWinner(m);
                    const side = (id: string | null, p: Person, a: Arch, archId: string | null) => {
                      const won = !!w && w === id;
                      const cls = won ? (ri === last ? "won champ" : "won") : w ? "lost" : "";
                      return slot(`${m.id}-${id}`, p, a, archId, cls, won ? (m.score || "W") : "");
                    };
                    return (
                      <div key={m.id} className="br-cell">
                        <div className="br-match">
                          {side(m.player_a, m.pa, m.ha, m.archetype_a)}
                          {side(m.player_b, m.pb, m.hb, m.archetype_b)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  if (!placings.length) return null;
  return (
    <div className="bracket placings">
      {placings.map((g) => (
        <section key={g.label} className="br-round">
          <h3 className="br-label">{g.label}</h3>
          <div className="br-col">
            <div className="br-match">
              {g.rows.map((r) => slot(r.id, r.players, r.archetypes, r.archetype_id, r.placement === 1 ? "won champ" : "",
                placementLabel(r.placement, r.placement_label)))}
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}

// matches two by two when the next round has connectors to draw, else one by one
function pairs<T>(xs: T[], paired: boolean): T[][] {
  if (!paired) return xs.map((x) => [x]);
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += 2) out.push(xs.slice(i, i + 2));
  return out;
}
