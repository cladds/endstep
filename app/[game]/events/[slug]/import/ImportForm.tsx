"use client";
import { useActionState } from "react";
import { placementLabel } from "@/lib/types";
import type { PreviewState } from "./actions";

type Props = {
  preview: (prev: PreviewState, form: FormData) => Promise<PreviewState>;
  commit: (form: FormData) => Promise<void>;
  /** what the third column holds in this game: "Hero", "Deck", "Archetype" */
  unit?: string;
};

const EXAMPLE = `Place,Player,Hero,Record,Decklist,Country
1,Jo Bloggs,"Fai, Rising Rebellion",8-1,https://fabrary.net/decks/...,GB
2,Ana Cruz,"Bravo, Showstopper",7-2,,ES
3-4,Sam Lee,Kano,7-2,,US`;

export default function ImportForm({ preview, commit, unit = "Hero" }: Props) {
  const [state, action, pending] = useActionState(preview, null);

  return (
    <>
      <form action={action} className="panel">
        <label htmlFor="csv">Paste the top cut from a spreadsheet or as CSV</label>
        <textarea id="csv" name="csv" rows={12} defaultValue={state?.text ?? ""} placeholder={EXAMPLE} required />
        <p className="meta">
          One player per line: place, player, hero, record, decklist link, country. Record, link and country can be left off.
          Places can be 1, 2, 3-4 or Top 8. Write heroes as they're printed on the card.
        </p>
        <button type="submit" disabled={pending}>{pending ? "Checking" : "Check before importing"}</button>
      </form>

      {state && (
        <section className="panel">
          <h2>Preview</h2>
          {state.errors.length > 0 && (
            <ul style={{ color: "var(--accent)" }}>
              {state.errors.map((e) => <li key={e}>{e}</li>)}
            </ul>
          )}
          {state.rows.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Place</th><th>Player</th><th>Match</th><th>{unit}</th><th>Record</th><th>List</th></tr></thead>
                <tbody>
                  {state.rows.map((r) => (
                    <tr key={r.line}>
                      <td>{placementLabel(r.placement, r.placement_label)}</td>
                      <td>{r.player} {r.country && <span className="meta">{r.country}</span>}</td>
                      <td>
                        <span className={r.playerStatus === "existing" ? "tag format" : "tag"}>
                          {r.playerStatus === "existing" ? "found" : r.playerStatus === "new" ? "new" : "check"}
                        </span>{" "}
                        {r.playerStatus !== "existing" && <span className="meta">{r.playerLabel}</span>}
                      </td>
                      <td>{r.heroName ?? <span style={{ color: "var(--accent)" }}>{r.hero}?</span>}</td>
                      <td>{r.wins != null ? `${r.wins}-${r.losses ?? 0}${r.draws ? `-${r.draws}` : ""}` : "-"}</td>
                      <td>{r.decklist_url ? "yes" : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {state.ok && (
            <form action={commit}>
              <input type="hidden" name="csv" value={state.text} />
              <label htmlFor="source_url">Where were these results published?</label>
              <input id="source_url" name="source_url" type="url" required placeholder="https://fabtcg.com/articles/..." />
              <p><button type="submit">Import {state.rows.length} results</button></p>
            </form>
          )}
        </section>
      )}
    </>
  );
}
