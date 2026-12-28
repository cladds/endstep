"use client";
import Link from "@/components/Link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Flag from "@/components/Flag";
import {
  MODES, addResult, artCrop, clock, emptyStats, fold, liveStreak, msToNext, puzzleNumber, shareText, validSave, validStats,
  type Mode, type Stats, type Tile,
} from "@/lib/daily";

// One mode of Endstep Daily. The browser holds the guesses and stats (localStorage); every guess is
// checked by /api/daily/<mode>/guess, which sends the answer only once the game is over.

type Row = { id: string; label: string; tiles: Tile[] };
type Answer = { name: string; href: string; image?: string | null; artist?: string | null; country?: string | null; event?: string; eventHref?: string; hero?: string; heroHref?: string; year?: number };
type Saved = { n: number; rows: Row[]; done: boolean; won: boolean; answer: Answer | null };

export const saveKey = (game: string, mode: Mode) => `endstep-daily:${game}:${mode}`;
export const statsKey = (game: string, mode: Mode) => `endstep-daily-stats:${game}:${mode}`;
function read<T>(key: string): T | null {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : null; } catch { return null; }
}
function write(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode or full */ }
}

// saved state is only trusted once it has the right shape; anything else starts fresh
const readSave = (game: string, mode: Mode, n: number | null): Saved | null => {
  const v = read<Saved>(saveKey(game, mode));
  return validSave(v, mode) && v!.n === n ? v : null;
};
export const readStats = (game: string, mode: Mode): Stats => {
  const v = read<Stats>(statsKey(game, mode));
  return validStats(v, MODES[mode].max) ? v : emptyStats(MODES[mode].max);
};

const WAITS = [1500, 4000, 10000];
/** Runs load until it works: three quiet retries, then failed is true and retry() starts again. */
export function useLoad<T>(load: (() => Promise<T>) | null, key: string): { data: T | null; failed: boolean; retry: () => void } {
  const [data, setData] = useState<{ key: string; v: T } | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const fn = useRef(load);
  fn.current = load;
  const ready = load != null;
  useEffect(() => {
    if (!ready) return;
    let live = true, timer: ReturnType<typeof setTimeout>;
    setFailed(false);
    const go = (i: number) => fn.current!().then((v) => { if (live) setData({ key, v }); }, () => {
      if (!live) return;
      if (i < WAITS.length) timer = setTimeout(() => go(i + 1), WAITS[i]);
      else setFailed(true);
    });
    go(0);
    return () => { live = false; clearTimeout(timer); };
  }, [key, round, ready]);
  return { data: data?.key === key ? data.v : null, failed, retry: () => setRound((x) => x + 1) };
}
export const getJson = <T,>(url: string): Promise<T> => fetch(url).then((r) => (r.ok ? r.json() as Promise<T> : Promise.reject(new Error(String(r.status)))));

/** Today's puzzle number and the time to the next one, ticking each second. null until mounted. */
export function useToday() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now == null ? null : { n: puzzleNumber(now), left: clock(msToNext(now)) };
}

const PLACEHOLDER: Record<Mode, string> = { card: "Type a card name", art: "Type a card name", champion: "Type a player" };
const ARROW = { up: "▲", down: "▼" };

export default function DailyGame({ game, mode }: { game: string; mode: Mode }) {
  const cfg = MODES[mode];
  const today = useToday();
  const n = today?.n ?? null;
  const { data: list, failed: listErr, retry: retryList } = useLoad(() => getJson<[string, string][]>(`/api/daily/${mode}/list`), mode);
  const [state, setState] = useState<Saved | null>(null);
  const [stats, setStats] = useState<Stats>(() => emptyStats(cfg.max));
  const [token, setToken] = useState<string | null>(null); // practice game (card mode)
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // load today's saved game; a new day (or the countdown running out) starts fresh
  useEffect(() => {
    if (n == null || token) return;
    setState((cur) => {
      if (cur?.n === n) return cur;
      return readSave(game, mode, n) ?? { n, rows: [], done: false, won: false, answer: null };
    });
    setStats(readStats(game, mode));
  }, [n, game, mode, token]);

  const guessed = useMemo(() => new Set(state?.rows.map((r) => r.id)), [state]);

  const submit = useCallback(async (id: string, label: string) => {
    if (!state || state.done || busy || guessed.has(id)) return;
    setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/daily/${mode}/guess`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ n: state.n, guess: id, count: state.rows.length + 1, ...(token ? { token } : {}) }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out?.error ?? "error");
      const rows = [...state.rows, { id, label, tiles: out.tiles as Tile[] }];
      const done = Boolean(out.win || out.answer);
      const next: Saved = { ...state, rows, done, won: Boolean(out.win), answer: out.answer ?? null };
      setState(next);
      if (!token) {
        write(saveKey(game, mode), next);
        if (done) {
          const s = addResult(readStats(game, mode), state.n, next.won, rows.length);
          write(statsKey(game, mode), s);
          setStats(s);
        }
      }
    } catch {
      setErr("That guess didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }, [state, busy, guessed, mode, token, game]);

  const practice = () => {
    const t = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).replace(/[^\w-]/g, "");
    setToken(t);
    setState({ n: n ?? 0, rows: [], done: false, won: false, answer: null });
  };
  const backToToday = () => {
    setToken(null);
    setState(readSave(game, mode, n) ?? { n: n ?? 0, rows: [], done: false, won: false, answer: null });
  };

  if (!today || !state) return <div className="dl-loading" aria-busy="true" />;

  const misses = state.rows.length - (state.won ? 1 : 0);
  const title = token ? "Unlimited" : `#${state.n}`;

  return (
    <div className={`dl dl-m-${mode}`}>
      <div className="dl-bar">
        <span className="dl-num">{title}</span>
        <span className="dl-count">{state.done ? (state.won ? `Solved in ${state.rows.length}` : "Out of guesses") : `Guess ${state.rows.length + 1} of ${cfg.max}`}</span>
        {!token && <span className="dl-next">Next in <b>{today.left}</b></span>}
        {token && <button type="button" className="dl-link" onClick={backToToday}>Back to #{today.n}</button>}
      </div>

      {mode === "art" && (
        <ArtFrame n={state.n} step={misses} answer={state.done ? state.answer : null} />
      )}

      {!state.done && (
        list ? <Picker list={list} exclude={guessed} placeholder={PLACEHOLDER[mode]} disabled={busy} onPick={submit} />
          : listErr ? <p className="dl-err" role="alert">The names didn&apos;t load. <button type="button" className="dl-link" onClick={retryList}>Try again</button></p>
          : <p className="dl-wait" role="status">Loading names</p>
      )}
      {busy && <p className="dl-wait" role="status">Checking</p>}
      {err && <p className="dl-err" role="alert">{err}</p>}

      {state.done && (
        <Reveal mode={mode} game={game} state={state} stats={stats} practice={Boolean(token)}
          onPractice={mode === "card" ? practice : undefined} streak={liveStreak(stats, today.n)} />
      )}

      {mode === "art" ? <ArtGuesses rows={state.rows} max={cfg.max} /> : <Board mode={mode} rows={state.rows} />}
      {mode !== "art" && <Legend mode={mode} />}
      {mode === "card" && !token && !state.done && (
        <p className="dl-foot"><button type="button" className="dl-link" onClick={practice}>Unlimited</button> <span className="meta">Practice on random cards. Doesn&apos;t count toward your stats.</span></p>
      )}
    </div>
  );
}

// ---------- autocomplete ----------

export function Picker({ list, exclude, placeholder, disabled, onPick, autoFocus }: {
  list: [string, string][]; exclude: Set<string>; placeholder: string; disabled: boolean; onPick: (id: string, label: string) => void; autoFocus?: boolean;
}) {
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const [open, setOpen] = useState(false);
  const folded = useMemo(() => list.map(([id, label]) => ({ id, label, f: fold(label) })), [list]);
  const hits = useMemo(() => {
    const k = fold(q);
    if (!k) return [];
    const words = k.split(" ");
    return folded.filter((x) => !exclude.has(x.id) && words.every((w) => x.f.includes(w)))
      .sort((a, b) => Number(!a.f.startsWith(k)) - Number(!b.f.startsWith(k)) || a.f.length - b.f.length)
      .slice(0, 8);
  }, [q, folded, exclude]);
  const pick = (i: number) => {
    const h = hits[i];
    if (!h) return;
    onPick(h.id, h.label);
    setQ(""); setHi(0); setOpen(false);
  };
  return (
    <div className="dl-pick">
      <input value={q} placeholder={placeholder} disabled={disabled} autoComplete="off" spellCheck={false} autoFocus={autoFocus} enterKeyHint="go"
        role="combobox" aria-expanded={open && hits.length > 0} aria-controls="dl-suggest" aria-autocomplete="list"
        onChange={(e) => { setQ(e.target.value); setHi(0); setOpen(true); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          else if (e.key === "Enter") { e.preventDefault(); pick(hi); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {open && hits.length > 0 && (
        <ul id="dl-suggest" className="dl-suggest" role="listbox">
          {hits.map((h, i) => (
            <li key={h.id} role="option" aria-selected={i === hi} className={i === hi ? "on" : undefined}
              onMouseDown={(e) => { e.preventDefault(); pick(i); }} onMouseEnter={() => setHi(i)}>{h.label}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- boards ----------

function Board({ mode, rows }: { mode: Mode; rows: Row[] }) {
  const cols = MODES[mode].cols;
  if (!rows.length) return null;
  return (
    <ol className="dl-rows" reversed>
      {[...rows].reverse().map((r, ri) => (
        <li key={r.id} className={ri === 0 ? "dl-new" : undefined}>
          <span className="dl-guess">{r.label}</span>
          <div className="dl-tiles">
            {r.tiles.map((t, i) => (
              <div key={i} className={`dl-tile dl-${t.s}`} style={{ animationDelay: ri === 0 ? `${i * 60}ms` : undefined }}>
                <span className="dl-col">{cols[i]}</span>
                <span className="dl-val">
                  {t.flag && <Flag code={t.flag} size={14} />}
                  {t.v}
                  {t.d && <span className="dl-arrow" aria-label={t.d === "up" ? "higher" : "lower"}>{ARROW[t.d]}</span>}
                </span>
              </div>
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Legend({ mode }: { mode: Mode }) {
  return (
    <div className="dl-legend">
      <span><i className="dl-key dl-hit" />Match</span>
      <span><i className="dl-key dl-near" />{mode === "champion" ? "Same region or class" : "Shares one"}</span>
      <span><i className="dl-key dl-miss" />Miss</span>
      <span>▲▼ Answer is higher or lower</span>
      {mode === "champion" && <span className="dl-legend-note">Hero, year and event are from the player&apos;s biggest major win.</span>}
    </div>
  );
}

function ArtFrame({ n, step, answer }: { n: number; step: number; answer: Answer | null }) {
  const crop = artCrop(n, step);
  const src = `/api/daily/art/image?n=${n}`;
  const { data: ready, failed, retry } = useLoad(() => new Promise<true>((ok, no) => {
    const img = new Image();
    img.onload = () => ok(true);
    img.onerror = () => no(new Error("art"));
    img.src = src;
  }), src);
  if (answer?.image) return null; // the reveal shows the whole card
  return (
    <div className="dl-art">
      {failed ? (
        <div className="dl-art-img failed" role="alert">
          <p>The art didn&apos;t load. <button type="button" className="dl-link" onClick={retry}>Try again</button></p>
        </div>
      ) : (
        <div className={`dl-art-img${ready ? " ready" : ""}`} role="img" aria-label={ready ? "Part of the card's art" : "Loading art"}
          style={{ backgroundImage: ready ? `url(${src})` : undefined, backgroundSize: crop.size, backgroundPosition: crop.pos }} />
      )}
      <div className="dl-steps" aria-hidden="true">{Array.from({ length: MODES.art.max }, (_, i) => <i key={i} className={i <= step ? "on" : undefined} />)}</div>
    </div>
  );
}

function ArtGuesses({ rows, max }: { rows: Row[]; max: number }) {
  if (!rows.length) return null;
  return (
    <ol className="dl-art-rows">
      {rows.map((r, i) => (
        <li key={r.id} className={`dl-${r.tiles[0]?.s ?? "miss"}`}><span>{i + 1}/{max}</span>{r.label}</li>
      ))}
    </ol>
  );
}

// ---------- end of game ----------

function Reveal({ mode, game, state, stats, practice, onPractice, streak }: {
  mode: Mode; game: string; state: Saved; stats: Stats; practice: boolean; onPractice?: () => void; streak: number;
}) {
  const a = state.answer;
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const text = shareText({ n: state.n, mode, rows: state.rows.map((r) => r.tiles.map((t) => t.s)), won: state.won, url: `${location.origin}/${game}/daily/${mode}` });
    try {
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    } catch { /* closed the share sheet */ }
  };
  return (
    <section className={`dl-reveal ${state.won ? "won" : "lost"}`}>
      <div className="dl-answer">
        {a?.image && (mode !== "champion") && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="dl-card" src={a.image} alt={a.name} width={273} height={381} />
        )}
        <div className="dl-answer-text">
          <span className="dl-kicker">{state.won ? (state.rows.length === 1 ? "First guess" : `Got it in ${state.rows.length}`) : "The answer"}</span>
          {a && (mode === "champion" ? (
            <>
              <Link href={a.href} className="dl-name"><Flag code={a.country} size={20} /> {a.name}</Link>
              <p>Won <Link href={a.eventHref!}>{a.event}</Link> ({a.year}) with <Link href={a.heroHref!}>{a.hero}</Link>.</p>
            </>
          ) : (
            <>
              <Link href={a.href} className="dl-name">{a.name}</Link>
              {a.artist && <p className="meta">Art by {a.artist}</p>}
            </>
          ))}
          <div className="dl-actions">
            {!practice && <button type="button" onClick={share}>{copied ? "Copied" : "Share result"}</button>}
            {onPractice && <button type="button" className="secondary" onClick={onPractice}>{practice ? "New card" : "Unlimited"}</button>}
          </div>
        </div>
      </div>
      {!practice && <StatsPanel stats={stats} streak={streak} today={state.won ? state.rows.length : 0} />}
    </section>
  );
}

export function StatsPanel({ stats, streak, today }: { stats: Stats; streak: number; today: number }) {
  const top = Math.max(1, ...stats.hist);
  return (
    <div className="dl-stats">
      <div className="dl-nums">
        <span><b>{stats.played}</b>Played</span>
        <span><b>{stats.played ? Math.round((stats.won / stats.played) * 100) : 0}%</b>Won</span>
        <span><b>{streak}</b>Streak</span>
        <span><b>{stats.best}</b>Best</span>
      </div>
      <ol className="dl-hist">
        {stats.hist.map((c, i) => (
          <li key={i}><span>{i + 1}</span><i className={today === i + 1 ? "on" : c ? undefined : "zero"} style={{ width: `${Math.max(6, (c / top) * 100)}%` }}>{c}</i></li>
        ))}
      </ol>
    </div>
  );
}
