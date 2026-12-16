"use client";
import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

// Type to search a table by name, pick a row, submit its id under `name`.
export type PickerSource = "players" | "events" | "archetypes" | "teams";

type Option = { id: string; name: string; hint?: string };

const SELECT: Record<PickerSource, string> = {
  players: "id, name, country",
  events: "id, name, start_date",
  archetypes: "id, name",
  teams: "id, name, country",
};

export default function SearchPicker({
  name, source, gameId, initial,
}: { name: string; source: PickerSource; gameId?: string; initial?: Option | null }) {
  const [picked, setPicked] = useState<Option | null>(initial ?? null);
  const [q, setQ] = useState(initial?.name ?? "");
  const [options, setOptions] = useState<Option[]>([]);
  const [open, setOpen] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (!open || q.trim().length < 2 || q === picked?.name) { setOptions([]); return; }
    const id = ++seq.current;
    const t = setTimeout(async () => {
      let query = supabaseBrowser()
        .from(source).select(SELECT[source]).is("deleted_at", null)
        .ilike("name", `%${q.trim().replace(/[%_]/g, "")}%`).order("name").limit(12);
      if (gameId && source !== "players" && source !== "teams") query = query.eq("game_id", gameId);
      const { data } = await query;
      if (id !== seq.current) return; // a newer search started
      setOptions((data ?? []).map((r: any) => ({
        id: r.id, name: r.name, hint: r.country ?? r.start_date ?? undefined,
      })));
    }, 200);
    return () => clearTimeout(t);
  }, [q, open, source, gameId, picked]);

  return (
    <div style={{ position: "relative" }}>
      <input type="hidden" name={name} value={picked?.id ?? ""} />
      <input
        id={name}
        value={q}
        autoComplete="off"
        placeholder={`Search ${source === "archetypes" ? "heroes" : source}`}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQ(e.target.value); setPicked(null); }}
        aria-invalid={q !== "" && !picked}
      />
      {open && options.length > 0 && (
        <ul role="listbox" style={{
          position: "absolute", zIndex: 10, left: 0, right: 0, margin: 0, padding: 0, listStyle: "none",
          background: "var(--white)", border: "1px solid var(--rule)", borderRadius: 6, maxHeight: 280, overflowY: "auto",
        }}>
          {options.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setPicked(o); setQ(o.name); setOpen(false); }}
                style={{
                  width: "100%", textAlign: "left", background: "none", color: "var(--black)", borderRadius: 0,
                  padding: "8px 10px", fontFamily: "var(--body)", fontWeight: 500, textTransform: "none", letterSpacing: 0, fontSize: 15,
                }}
              >
                {o.name} {o.hint && <span className="meta">{o.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {q !== "" && !picked && <span className="meta">Choose a match from the list.</span>}
    </div>
  );
}
