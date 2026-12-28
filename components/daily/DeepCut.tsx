"use client";
import Link from "@/components/Link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Flag from "@/components/Flag";
import { Picker, getJson, useLoad, useToday } from "@/components/daily/DailyGame";
import { MAX_SCORE, PROMPTS, SECONDS, addDeep, deepShare, emptyDeepStats, validDeepStats, validRun, type DeepStats, type Kind } from "@/lib/deepcut";

// Deep Cut: 7 prompts, 25 seconds each, rarer right answers score more. The browser keeps the run and
// stats (localStorage); /api/daily/deepcut/guess scores each answer from the day's cached prompts.

type Prompt = { text: string; kind: Kind; answers: number };
type Ent = { id: string; label: string; href: string | null; fact: string | null; score?: number };
type Result = { valid: boolean; score: number; answer: Ent | null; common: Ent; rare: Ent | null; count: number };
type Phase = "intro" | "prompt" | "reveal" | "done";
type Saved = { n: number; phase: Phase; results: Result[]; started: number | null };
type Lists = { hero: [string, string][]; player: [string, string][]; country: [string, string][]; card: string[] };

const KEY = (game: string) => `endstep-daily:${game}:deepcut`;
const STATS = (game: string) => `endstep-daily-stats:${game}:deepcut`;
const read = <T,>(k: string): T | null => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const readStats = (game: string): DeepStats => { const v = read<DeepStats>(STATS(game)); return validDeepStats(v) ? v : emptyDeepStats(); };
const HOLDER: Record<Kind, string> = { hero: "Type a hero", player: "Type a player", card: "Type a card", country: "Type a country" };
const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function DeepCut({ game }: { game: string }) {
  const today = useToday();
  const n = today?.n ?? null;
  const day = useLoad(n == null ? null : () => getJson<{ prompts: Prompt[] }>(`/api/daily/deepcut/day?n=${n}`), String(n));
  const names = useLoad(() => getJson<Lists>("/api/daily/deepcut/list"), "list");
  const prompts = day.data?.prompts ?? null, lists = names.data;
  const [s, setS] = useState<Saved | null>(null);
  const [stats, setStats] = useState<DeepStats>(emptyDeepStats);
  const [busy, setBusy] = useState(false);
  const [unsent, setUnsent] = useState<string | null>(null); // an answer that didn't go through ("" = time ran out)
  const sending = useRef(false);

  useEffect(() => {
    if (n == null) return;
    setS((cur) => {
      if (cur?.n === n) return cur;
      const saved = read<Saved>(KEY(game));
      return validRun(saved) && saved!.n === n ? saved : { n, phase: "intro", results: [], started: null };
    });
    setStats(readStats(game));
  }, [n, game]);

  const save = useCallback((next: Saved) => { setS(next); write(KEY(game), next); }, [game]);
  const i = s ? (s.phase === "reveal" ? s.results.length - 1 : s.results.length) : 0;

  const answer = useCallback(async (id: string) => {
    if (!s || s.phase !== "prompt" || sending.current) return;
    sending.current = true; setBusy(true); setUnsent(null);
    try {
      const res = await fetch("/api/daily/deepcut/guess", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ n: s.n, i: s.results.length, id }) });
      if (!res.ok) throw new Error();
      const r = (await res.json()) as Result;
      save({ ...s, phase: "reveal", results: [...s.results, r], started: null });
    } catch {
      setUnsent(id); // the prompt stays up with a button that sends the same answer again
    } finally {
      sending.current = false; setBusy(false);
    }
  }, [s, save]);

  const next = useCallback(() => {
    if (!s) return;
    if (s.results.length >= PROMPTS || (prompts && s.results.length >= prompts.length)) {
      const total = s.results.reduce((t, r) => t + r.score, 0);
      const st = addDeep(readStats(game), s.n, total);
      write(STATS(game), st); setStats(st);
      save({ ...s, phase: "done" });
    } else save({ ...s, phase: "prompt", started: Date.now() });
  }, [s, prompts, game, save]);

  if (day.failed || names.failed) return (
    <div className="dc-stage dc-loading" role="alert">
      <div><p>Today&apos;s Deep Cut didn&apos;t load.</p><button type="button" className="dc-go" onClick={() => { if (day.failed) day.retry(); if (names.failed) names.retry(); }}>Try again</button></div>
    </div>
  );
  if (!today || !s || !prompts || !lists) return <div className="dc-stage dc-loading" aria-busy="true"><span className="dc-num" role="status">Loading Deep Cut</span></div>;

  if (s.phase === "intro") return (
    <div className="dc-stage dc-intro">
      <div className="dc-top"><span className="dc-num">#{s.n}</span><span className="dc-step">{prompts.length} prompts</span></div>
      <ol className="dc-rules">
        <li><b>{prompts.length}</b> prompts</li>
        <li><b>{SECONDS}</b> seconds each</li>
        <li><b>{MAX_SCORE}</b> points for the rarest answer</li>
      </ol>
      <p className="dc-how">Any right answer scores. The less often it shows up in our results and decklists, the more it&apos;s worth.</p>
      <button type="button" className="dc-go" autoFocus onClick={() => save({ ...s, phase: "prompt", started: Date.now() })}>Start</button>
    </div>
  );

  if (s.phase === "done" || !prompts[i]) return <End game={game} s={s} prompts={prompts} stats={stats} left={today.left} />;

  const p = prompts[i];
  const r = s.phase === "reveal" ? s.results[i] : null;
  const total = s.results.reduce((t, x) => t + x.score, 0);
  const list: [string, string][] = p.kind === "card" ? lists.card.map((c) => [c, c]) : lists[p.kind];
  return (
    <div className="dc-stage">
      <div className="dc-top">
        <span className="dc-num">#{s.n}</span>
        <span className="dc-step">{i + 1} / {prompts.length}</span>
        <span className="dc-total"><b>{total}</b> pts</span>
      </div>
      <Pips results={s.results} count={prompts.length} at={i} />
      <h2 className="dc-prompt" key={i}>{p.text}</h2>
      {s.phase === "prompt" && s.started != null && (
        <>
          <Timer key={`t${i}`} started={s.started} onEnd={() => answer(unsent ?? "")} />
          <PromptInput kind={p.kind} list={list} busy={busy || unsent != null} onPick={(id) => answer(id)} />
          {unsent != null ? (
            <p className="dc-hint" role="alert">Your answer didn&apos;t go through. <button type="button" className="dc-retry" onClick={() => answer(unsent)}>Send it again</button></p>
          ) : <p className="dc-hint" role={busy ? "status" : undefined}>{busy ? "Checking" : `${p.answers} right answers`}</p>}
        </>
      )}
      {r && <Reveal key={`r${i}`} r={r} kind={p.kind} last={i + 1 >= prompts.length} onNext={next} />}
    </div>
  );
}

function PromptInput({ kind, list, busy, onPick }: { kind: Kind; list: [string, string][]; busy: boolean; onPick: (id: string) => void }) {
  const none = useMemo(() => new Set<string>(), []);
  return <div className="dc-input"><Picker list={list} exclude={none} placeholder={HOLDER[kind]} disabled={busy} onPick={(id) => onPick(id)} autoFocus /></div>;
}

function Timer({ started, onEnd }: { started: number; onEnd: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, SECONDS * 1000 - (Date.now() - started)));
  const fired = useRef(false);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    const t = setInterval(() => {
      const l = Math.max(0, SECONDS * 1000 - (Date.now() - started));
      setLeft(l);
      if (l <= 0 && !fired.current) { fired.current = true; end.current(); }
    }, 100);
    return () => clearInterval(t);
  }, [started]);
  const elapsed = SECONDS * 1000 - left;
  return (
    <div className={`dc-timer${left <= 5000 ? " low" : ""}`} role="timer" aria-label={`${Math.ceil(left / 1000)} seconds left`}>
      <div className="dc-bar"><i style={{ animationDuration: `${SECONDS}s`, animationDelay: `-${elapsed / 1000}s` }} /></div>
      <span className="dc-secs">{Math.ceil(left / 1000)}</span>
    </div>
  );
}

function useCount(to: number) {
  const [v, setV] = useState(() => (reduced() ? to : 0));
  useEffect(() => {
    if (reduced() || to === 0) { setV(to); return; }
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 650);
      setV(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return v;
}

const Name = ({ e, kind }: { e: Ent; kind: Kind }) => {
  const label = kind === "country" ? <><Flag code={e.id} size={16} /> {e.label}</> : e.label;
  return e.href ? <Link href={e.href}>{label}</Link> : <span>{label}</span>;
};

function Reveal({ r, kind, last, onNext }: { r: Result; kind: Kind; last: boolean; onNext: () => void }) {
  const pts = useCount(r.score);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { btn.current?.focus(); }, []);
  const tone = !r.valid ? "zero" : r.score >= 75 ? "deep" : r.score >= 40 ? "mid" : "low";
  return (
    <div className={`dc-reveal ${tone}`}>
      <div className="dc-score">
        <span className="dc-pts">{pts}</span>
        <span className="dc-pts-label">{r.valid ? (r.score >= 90 ? "Deep cut" : r.score >= 75 ? "Rare" : r.score >= 40 ? "Uncommon" : "Common") : r.answer ? "Not a right answer" : "Out of time"}</span>
      </div>
      <div className="dc-facts">
        {r.answer && (
          <p className="dc-yours"><span className="dc-k">You said</span><Name e={r.answer} kind={kind} />{r.answer.fact && <span className="dc-f">{r.answer.fact}</span>}</p>
        )}
        <p><span className="dc-k">Most common</span><Name e={r.common} kind={kind} /><span className="dc-f">{r.common.fact} · {r.common.score} pts</span></p>
        {r.rare && r.rare.id !== r.answer?.id && <p><span className="dc-k">A deep cut</span><Name e={r.rare} kind={kind} /><span className="dc-f">{r.rare.fact} · {r.rare.score} pts</span></p>}
      </div>
      <button ref={btn} type="button" className="dc-go" onClick={onNext}>{last ? "See your score" : "Next prompt"}</button>
    </div>
  );
}

function Pips({ results, count, at }: { results: Result[]; count: number; at: number }) {
  return (
    <ol className="dc-pips" aria-hidden="true">
      {Array.from({ length: count }, (_, k) => {
        const r = results[k];
        return <li key={k} className={r ? (r.score >= 75 ? "deep" : r.score >= 40 ? "mid" : r.score > 0 ? "low" : "zero") : k === at ? "now" : undefined} />;
      })}
    </ol>
  );
}

const tone = (r: Result) => (r.score >= 75 ? "deep" : r.score >= 40 ? "mid" : r.score > 0 ? "low" : "zero");

function End({ game, s, prompts, stats, left }: { game: string; s: Saved; prompts: Prompt[]; stats: DeepStats; left: string }) {
  const total = s.results.reduce((t, r) => t + r.score, 0);
  const shown = useCount(total);
  const max = prompts.length * MAX_SCORE;
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const text = deepShare(s.n, s.results.map((r) => r.score), `${location.origin}/${game}/daily/deepcut`);
    try {
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    } catch { /* closed the share sheet */ }
  };
  return (
    <div className="dc-end">
      <div className="dc-final">
        <span className="dc-num">Deep Cut #{s.n}</span>
        <span className="dc-big"><b>{shown}</b><span>/{max}</span></span>
        <ol className="dc-blocks" aria-label="Score per prompt">
          {s.results.map((r, k) => <li key={k} className={tone(r)} style={{ animationDelay: `${k * 70}ms` }}><span>{r.score}</span></li>)}
        </ol>
        <div className="dc-actions">
          <button type="button" onClick={share}>{copied ? "Copied" : "Share score"}</button>
          <span className="dl-next">Next Deep Cut in <b>{left}</b></span>
        </div>
      </div>
      <ol className="dc-recap">
        {s.results.map((r, k) => (
          <li key={k}>
            <span className="dc-recap-q">{prompts[k]?.text}</span>
            <span className="dc-recap-a">{r.answer ? <Name e={r.answer} kind={prompts[k]?.kind ?? "hero"} /> : <span className="meta">No answer</span>}{!r.valid && r.answer && <span className="dc-x"> (wrong)</span>}</span>
            <span className="dc-recap-bar"><i className={r.score >= 75 ? "deep" : r.score >= 40 ? "mid" : r.score > 0 ? "low" : "zero"} style={{ width: `${Math.max(r.score, 2)}%` }} /></span>
            <span className="dc-recap-pts">{r.score}</span>
          </li>
        ))}
      </ol>
      <div className="dl-nums dc-stats">
        <span><b>{stats.played}</b>Played</span>
        <span><b>{stats.best}</b>Best</span>
        <span><b>{stats.played ? Math.round(stats.sum / stats.played) : 0}</b>Average</span>
        <span><b>{stats.last >= s.n - 1 ? stats.streak : 0}</b>Streak</span>
      </div>
    </div>
  );
}
