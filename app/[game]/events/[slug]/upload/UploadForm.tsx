"use client";
import { useActionState } from "react";
import { placementLabel } from "@/lib/types";
import { MATCH_FIELDS, MATCH_PRESETS, STANDING_FIELDS, STANDING_PRESETS } from "@/lib/import/tcgplus-csv";
import type { UploadState } from "./actions";

type Props = {
  unit: string;
  preview: (prev: UploadState, form: FormData) => Promise<UploadState>;
  commit: (form: FormData) => Promise<void>;
};

const SHOW = 60; // preview rows; the rest are counted

export default function UploadForm({ unit, preview, commit }: Props) {
  const [state, action, pending] = useActionState(preview, null);

  return (
    <>
      <form action={action} className="panel">
        <label htmlFor="standings_file">Standings CSV</label>
        <input id="standings_file" name="standings_file" type="file" accept=".csv,.tsv,.txt,text/csv" />
        <p className="meta">Or paste it:</p>
        <textarea name="standings_text" rows={6} defaultValue={state?.standingsText ?? ""} placeholder={"Ranking,Membership Number,User Name,Win Points,OMW %,OOMW %,Memo,Deck URLs\n1,...,Ana Cruz,18,62.5%,55.1%,OP12-061,"} />
        <input type="hidden" name="standings_text_name" value={state?.standingsName ?? ""} />

        <label htmlFor="preset">File type</label>
        <select id="preset" name="preset" defaultValue="tcgplus">
          {Object.entries(STANDING_PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
        </select>

        <label htmlFor="rounds">Swiss rounds</label>
        <input id="rounds" name="rounds" type="number" min={1} max={29} defaultValue={state?.rounds ?? ""} />
        <p className="meta">TCG+ exports give match points only. With the round count we can work out losses (3 points a win, 1 a draw).</p>

        <details>
          <summary>Column names (only if the file uses different headers)</summary>
          <p className="meta">Write the header as it appears in your file. Leave blank to use the file type above. Member numbers are only used to tell apart two players with the same name, and are never saved.</p>
          {STANDING_FIELDS.map(({ field, label }) => (
            <p key={field}><label>{label} <input name={`map_${field}`} placeholder={STANDING_PRESETS.tcgplus.mapping[field]?.[0] ?? STANDING_PRESETS.generic.mapping[field]?.[0] ?? ""} /></label></p>
          ))}
        </details>

        <details>
          <summary>Rounds CSV (optional): who played whom</summary>
          <p className="meta">TCG+ has no rounds export. If you have pairings with results from your own sheet or other software, add them here for head-to-head records. Player names must match the standings.</p>
          <input name="matches_file" type="file" accept=".csv,.tsv,.txt,text/csv" />
          <textarea name="matches_text" rows={4} defaultValue={state?.matchesText ?? ""} placeholder={"Round,Table,Player 1,Player 2,Winner\n1,1,Ana Cruz,Jo Bloggs,Ana Cruz\n1,2,Sam Lee,BYE,"} />
          <input type="hidden" name="matches_text_name" value={state?.matchesName ?? ""} />
          <input type="hidden" name="match_preset" value="generic" />
          {MATCH_FIELDS.map(({ field, label }) => (
            <p key={field}><label>{label} <input name={`mmap_${field}`} placeholder={MATCH_PRESETS.generic.mapping[field]?.[0] ?? ""} /></label></p>
          ))}
        </details>

        <button type="submit" disabled={pending}>{pending ? "Checking" : "Check before importing"}</button>
      </form>

      {state && (
        <section className="panel">
          <h2>Preview</h2>
          {state.errors.length > 0 && <ul style={{ color: "var(--accent)" }}>{state.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          {state.warnings.length > 0 && (
            <details open={state.warnings.length <= 8}>
              <summary>{state.warnings.length} note{state.warnings.length === 1 ? "" : "s"}</summary>
              <ul>{state.warnings.map((w) => <li key={w} className="meta">{w}</li>)}</ul>
            </details>
          )}
          {state.headers.length > 0 && (
            <p className="meta">
              Columns used: {Object.entries(state.columns).map(([f, h]) => `${f} = "${h}"`).join(", ")}
              {state.matchHeaders.length > 0 && <> · rounds: {Object.entries(state.matchColumns).map(([f, h]) => `${f} = "${h}"`).join(", ")}</>}
            </p>
          )}
          {state.rows.length > 0 && (
            <>
              <p className="meta">
                {state.rows.length} players
                {" · "}{state.rows.filter((r) => r.playerStatus === "existing").length} already on the wiki
                {" · "}{state.rows.filter((r) => r.archetypeId).length} with a {unit}
                {state.matches.count > 0 && <> · {state.matches.count} matches over {state.matches.rounds} rounds ({state.matches.byes} byes{state.matches.unknownResults ? `, ${state.matches.unknownResults} without a result` : ""})</>}
              </p>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Place</th><th>Player</th><th>Match</th><th>{unit[0].toUpperCase() + unit.slice(1)}</th><th>Record</th><th>Pts</th><th>List</th></tr></thead>
                  <tbody>
                    {state.rows.slice(0, SHOW).map((r) => (
                      <tr key={r.line}>
                        <td>{placementLabel(r.placement, null)}</td>
                        <td>{r.name} {r.country && <span className="meta">{r.country}</span>}</td>
                        <td>
                          <span className={r.playerStatus === "existing" ? "tag format" : "tag"}>
                            {r.playerStatus === "existing" ? "found" : r.playerStatus === "new" ? "new" : "check"}
                          </span>{" "}
                          {r.playerStatus !== "existing" && <span className="meta">{r.playerLabel}</span>}
                        </td>
                        <td>{r.archetypeName ?? (r.archetype ? <span style={{ color: "var(--accent)" }}>{r.archetype}?</span> : "")}</td>
                        <td>{r.wins != null ? `${r.wins}-${r.losses ?? "?"}${r.draws ? `-${r.draws}` : ""}` : "-"}</td>
                        <td>{r.points ?? ""}</td>
                        <td>{r.deck_url ? "yes" : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {state.rows.length > SHOW && <p className="meta">and {state.rows.length - SHOW} more</p>}
            </>
          )}
          {state.ok && (
            <form action={commit}>
              <input type="hidden" name="standings_text" value={state.standingsText} />
              <input type="hidden" name="standings_text_name" value={state.standingsName} />
              <input type="hidden" name="matches_text" value={state.matchesText} />
              <input type="hidden" name="matches_text_name" value={state.matchesName} />
              <input type="hidden" name="rounds" value={state.rounds ?? ""} />
              {/* the mapping that produced this preview */}
              <MappingEcho state={state} />
              <label htmlFor="source_url">Where are these standings from? (optional link)</label>
              <input id="source_url" name="source_url" type="url" placeholder="https://... organiser's post or event page" />
              <p className="meta">The file isn't kept, only a fingerprint of it, the columns used and your name, so moderators can trace every row back to this upload.</p>
              <p><button type="submit">Import {state.rows.length} results{state.matches.count ? ` and ${state.matches.count} matches` : ""}</button></p>
            </form>
          )}
        </section>
      )}
    </>
  );
}

/** Resend the exact headers the preview used, so commit parses the file the same way. */
function MappingEcho({ state }: { state: NonNullable<UploadState> }) {
  return (
    <>
      <input type="hidden" name="preset" value="exact" />
      <input type="hidden" name="match_preset" value="exact" />
      {STANDING_FIELDS.map(({ field }) => <input key={field} type="hidden" name={`map_${field}`} value={state.columns[field] ?? ""} />)}
      {MATCH_FIELDS.map(({ field }) => <input key={field} type="hidden" name={`mmap_${field}`} value={state.matchColumns[field] ?? ""} />)}
    </>
  );
}
