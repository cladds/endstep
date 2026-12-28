import Link from "@/components/Link";
import Flag from "@/components/Flag";
import Countdown from "@/components/Countdown";
import { tickerData, type TickerScope } from "@/lib/ticker-data";
import { countdownText, dayOf } from "@/lib/ticker";
import { safe } from "@/lib/summary";

// Strip under the site header: what's on now, else the next big event, and the latest winner.
// One strip per game plus one for all games, all server-rendered; CSS shows the one that matches
// the page (body:has(.game-<id>), set by app/[game]/layout.tsx). No data or a slow read: nothing.
const CAP_MS = 1500;
function capped<T>(p: Promise<T>): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { t = setTimeout(() => no(new Error("ticker timed out")), CAP_MS); });
  return Promise.race([p, late]).finally(() => clearTimeout(t));
}

export default async function Ticker({ games, active }: { games: string[]; active: string[] }) {
  if (!games.length) return null;
  const data = await safe(() => capped(tickerData(games, active)), null, "ticker");
  if (!data) return null;
  const strips = data.scopes.filter((s) => s.live.length || s.next || s.last.length);
  if (!strips.length) return null;
  const css = games.map((g) => `body:has(.game-${g.replace(/[^a-z0-9]/g, "")}) .ticker-all{display:none}`
    + (strips.some((s) => s.scope === g) ? `body:has(.game-${g.replace(/[^a-z0-9]/g, "")}) .ticker-${g}{display:block}` : "")).join("");
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `@supports selector(:has(a)){${css}}` }} />
      {strips.map((s) => <Strip key={s.scope} s={s} today={data.today} />)}
    </>
  );
}

const GAME: Record<string, string> = { fab: "FaB", ptcg: "Pokémon", mtg: "Magic" };

function Strip({ s, today }: { s: TickerScope; today: string }) {
  // the all-games strip names the game, so a Pokémon regional doesn't read as a FaB event
  const tag = (game: string) => (s.scope === "all" ? <span className="tk-game">{GAME[game] ?? game}</span> : null);
  const where = (e: { city: string | null; country: string | null }) => [e.city, e.country].filter(Boolean).join(", ");
  return (
    <div className={`ticker ticker-${s.scope.replace(/[^a-z0-9]/g, "")}`} aria-label="Events now and next">
      <ul className="ticker-inner">
        {s.live.map((e) => {
          const day = dayOf(e, today);
          return (
            <li key={e.id} className="tk-item tk-live">
              <span className="tk-label tk-label-live"><span className="tk-blink" aria-hidden="true" />Live</span>
              {tag(e.game_id)}
              <Link href={`/${e.game_id}/events/${e.slug}`}>{e.name}</Link>
              {day && <span className="tk-meta">Day {day}</span>}
              {e.country && <span className="tk-meta"><Flag code={e.country} size={14} /> {where(e)}</span>}
            </li>
          );
        })}
        {!s.live.length && s.next && (
          <li className="tk-item">
            <span className="tk-label">Next</span>
            {tag(s.next.game_id)}
            <Link href={`/${s.next.game_id}/events/${s.next.slug}`}>{s.next.name}</Link>
            <Countdown start={s.next.start_date} initial={countdownText(s.next.start_date, today)} />
          </li>
        )}
        {s.last.map(({ event: e, winner: w }) => (
          <li key={e.id} className="tk-item">
            <span className="tk-label">Last</span>
            {tag(e.game_id)}
            <Link href={`/${e.game_id}/events/${e.slug}`}>{e.name}</Link>
            {w.player && <Link className="tk-winner" href={`/players/${w.player.slug}`}><Flag code={w.player.country} size={14} /> {w.player.name}</Link>}
            {w.hero && <span className="tk-meta">{w.hero.name}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
