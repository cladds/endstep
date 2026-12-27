// Career story for notable player pages: a short opener paragraph and chapter links, built from the
// results and rivals the player page already loads. Deterministic templates, no AI at runtime.
// Pure, relative imports only, so lib/career.test.ts runs under plain node.
import {
  a, t, the, count, daysBetween, finishVerb, eventName, isMainEvent, month, monthYear, num, pick, shortHero, surname, upper,
  type Part, type Sentence,
} from "./story.ts";

export type CareerRow = {
  placement: number | null;
  hero: { slug: string; name: string } | null;
  event: { slug: string; name: string; start_date: string | null; tier: string; game_id: string; player_count?: number | null };
};
export type CareerRival = { slug: string; name: string; w: number; l: number; d: number };
export type Chapter = { key: string; title: string; lead: Part; detail: Sentence };
export type Career = { game: string; opener: Sentence[]; chapters: Chapter[]; tops: number; wins: number };

type Major = CareerRow & { event: CareerRow["event"] & { start_date: string } };

export const NOTABLE_TOPS = 3;
const RUN_DAYS = 183; // a "run" is top 8s inside about six months
const FORM_DAYS = 90;

const ord = (p: number) => {
  const s = ["th", "st", "nd", "rd"], v = p % 100;
  return p + (s[(v - 20) % 10] || s[v] || s[0]);
};

/** Densest stretch of top 8s inside RUN_DAYS: most top 8s, then the shortest span, then the latest. */
export function bestRun(dates: string[]): { from: number; to: number } | null {
  if (!dates.length) return null;
  let best = { from: 0, to: 0 };
  for (let i = 0, j = 0; i < dates.length; i++) {
    if (j < i) j = i;
    while (j + 1 < dates.length && daysBetween(dates[i], dates[j + 1]) <= RUN_DAYS) j++;
    const n = j - i + 1, bn = best.to - best.from + 1;
    const span = daysBetween(dates[i], dates[j]), bspan = daysBetween(dates[best.from], dates[best.to]);
    if (n > bn || (n === bn && span <= bspan)) best = { from: i, to: j };
  }
  return best;
}

/** Months a run covers, counted by calendar month: Mar to Jul is five months. */
export const monthsSpanned = (from: string, to: string) =>
  (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;

export function careerStory(input: {
  name: string; slug: string;
  results: CareerRow[];
  /** a game's major tiers, biggest first (gameConfig(game).major.tiers) */
  major: (game: string) => string[];
  rivals?: CareerRival[];
  today: string;
}): Career | null {
  const { name, slug, today } = input;
  const all = input.results.filter((r): r is Major =>
    !!r.event.start_date && r.event.start_date <= today && isMainEvent(r.event.name) && input.major(r.event.game_id).includes(r.event.tier));
  // one game's story: the one with the most major top 8s
  const byGame = new Map<string, Major[]>();
  for (const r of all) byGame.set(r.event.game_id, [...(byGame.get(r.event.game_id) ?? []), r]);
  const score = (rs: Major[]) => rs.filter((r) => r.placement != null && r.placement <= 8).length * 10 + rs.filter((r) => r.placement === 1).length;
  const game = [...byGame.entries()].sort((x, y) => score(y[1]) - score(x[1]))[0]?.[0];
  if (!game) return null;
  const tiers = input.major(game);
  const majors = byGame.get(game)!.sort((x, y) => x.event.start_date.localeCompare(y.event.start_date));
  const tops = majors.filter((r) => r.placement != null && r.placement <= 8);
  const wins = tops.filter((r) => r.placement === 1);
  if (tops.length < NOTABLE_TOPS && !wins.length) return null;

  const N = tops.length, sur = surname(name), Sur = upper(sur);
  const ev = (r: Major): Part => a(eventName(r.event.name), `/${game}/events/${r.event.slug}`);
  // in a sentence: "at the France National Championship 2025", "at Calling Lyon 2024"
  const evp = (r: Major): Part[] => [t(the(r.event.name)), ev(r)];
  const heroLink = (h: { slug: string; name: string }, full = false): Part => a(full ? h.name : shortHero(h.name), `/${game}/archetypes/${h.slug}`);
  const seed = (k: string) => `${slug}/${k}`;
  const last = majors[majors.length - 1];
  const active = daysBetween(last.event.start_date, today) <= 365;
  const firstYear = tops[0].event.start_date.slice(0, 4), lastYear = tops[N - 1].event.start_date.slice(0, 4);

  // signature hero: hero names grouped the way players say them ("Oscilio" covers both Oscilios)
  const heroGroups = new Map<string, { label: string; n: number; wins: number; last: string; slugs: Map<string, { slug: string; name: string; n: number }> }>();
  for (const r of tops) {
    if (!r.hero) continue;
    const k = shortHero(r.hero.name);
    const g = heroGroups.get(k) ?? { label: k, n: 0, wins: 0, last: "", slugs: new Map() };
    g.n++; if (r.placement === 1) g.wins++; g.last = r.event.start_date;
    const s = g.slugs.get(r.hero.slug) ?? { ...r.hero, n: 0 };
    s.n++; g.slugs.set(r.hero.slug, s);
    heroGroups.set(k, g);
  }
  const sig = [...heroGroups.values()].sort((x, y) => y.n - x.n || y.wins - x.wins || y.last.localeCompare(x.last))[0];
  const sigHero = sig ? [...sig.slugs.values()].sort((x, y) => y.n - x.n)[0] : null;
  const onSig = (rs: Major[]) => (sig ? rs.filter((r) => r.hero && shortHero(r.hero.name) === sig.label).length : 0);
  /** ", most of them on Arakni" for the given top 8s, or nothing when no hero stands out */
  const heroTail = (rs: Major[]): Part[] => {
    const k = onSig(rs);
    // only a hero that stands out: a third of them, or a quarter when that is three or more
    if (!sigHero || k < 2 || (k / rs.length < 0.34 && (k < 3 || k / rs.length < 0.25))) return [];
    const share = k === rs.length ? "all of them" : k / rs.length > 0.5 ? "most of them" : `${num(k)} of them`;
    return [t(`, ${share} on `), heroLink(sigHero)];
  };

  const opener: Sentence[] = [];
  const chapters: Chapter[] = [];
  const brk = tops[0];

  // 1. breakthrough and the count since
  if (N === 1) {
    opener.push([t(`${name} won `), ...evp(brk), ...(brk.hero ? [t(" on "), heroLink(brk.hero)] : []), t(".")]);
  } else if (!active) {
    const when = firstYear === lastYear ? `in ${firstYear}` : `between ${firstYear} and ${lastYear}`;
    opener.push(pick(seed("intro"), [
      [t(`${name} made ${count(N, "major top 8")} ${when}, starting at `), ...evp(brk), ...heroTail(tops), t(".")],
      [t(`${name} broke through at `), ...evp(brk), t(` and made ${count(N - 1, "more major top 8", "more major top 8s")} by ${lastYear}`), ...heroTail(tops.slice(1)), t(".")],
    ]));
  } else {
    const after = tops.slice(1), m = N - 1, won = brk.placement === 1;
    opener.push(pick(seed("intro"), [
      [t(`${name} broke through ${won ? "by winning" : "at"} `), ...evp(brk), t(` and has made ${count(m, "more major top 8", "more major top 8s")} since`), ...heroTail(after), t(".")],
      [t(`The first major top 8 for ${name} came ${won ? "with a win at" : "at"} `), ...evp(brk), t(`, and ${m === 1 ? "one more has" : `${num(m)} more have`} followed`), ...heroTail(after), t(".")],
      [t(won ? "Since winning " : "Since breaking through at "), ...evp(brk), t(`, ${name} has made ${count(m, "more major top 8", "more major top 8s")}`), ...heroTail(after), t(".")],
    ]));
  }
  chapters.push({
    key: "breakthrough", title: "Breakthrough", lead: ev(brk),
    detail: [t(`${ord(brk.placement!)} · ${monthYear(brk.event.start_date)}`), ...(brk.hero ? [t(" · "), heroLink(brk.hero, true)] : [])],
  });

  // 2. peak: the densest run of top 8s, else the best year
  const run = bestRun(tops.map((r) => r.event.start_date));
  const runRows = run ? tops.slice(run.from, run.to + 1) : [];
  const byYear = new Map<string, number>();
  for (const r of tops) byYear.set(r.event.start_date.slice(0, 4), (byYear.get(r.event.start_date.slice(0, 4)) ?? 0) + 1);
  const [bestYear, bestYearN] = [...byYear.entries()].sort((x, y) => y[1] - x[1] || y[0].localeCompare(x[0]))[0];
  if (runRows.length >= 3 && N >= 4) {
    const s = runRows[0].event.start_date, e = runRows[runRows.length - 1].event.start_date;
    const months = monthsSpanned(s, e), k = runRows.length, w = runRows.filter((r) => r.placement === 1).length;
    const span = months <= 1 ? "inside a month" : `in ${num(months)} months`;
    const sameYear = s.slice(0, 4) === e.slice(0, 4);
    const when = sameYear ? `in ${s.slice(0, 4)}` : `between ${monthYear(s)} and ${monthYear(e)}`;
    const wins = w === 0 ? "" : w === 1 ? ", one of them a win" : w === k ? `, and won ${w === 2 ? "both" : "all of them"}` : `, ${num(w)} of them wins`;
    opener.push(pick(seed("peak"), [
      [t(`The best run came ${when}, with ${num(k)} top 8s ${span}${wins}.`)],
      [t(`${Sur} peaked ${when}: ${num(k)} top 8s ${span}${wins}.`)],
      [t(`${upper(when)}, ${sur} made ${num(k)} top 8s ${span}${w ? wins : `, ${active ? "the best run so far" : "the best run on record"}`}.`)],
    ]));
    chapters.push({
      key: "peak", title: "Peak",
      lead: sameYear ? a(s.slice(0, 4), `/${game}/${s.slice(0, 4)}`) : t(`${monthYear(s)} to ${monthYear(e)}`),
      detail: [t(`${count(k, "top 8", "top 8s", true)} ${span}${sameYear ? `, ${month(s)} to ${month(e)}` : ""}`)],
    });
  } else if (bestYearN >= 2 && byYear.size > 1) {
    opener.push([t(`${bestYear} was the best year, with ${num(bestYearN)} major top 8s.`)]);
    chapters.push({ key: "peak", title: "Peak", lead: a(bestYear, `/${game}/${bestYear}`), detail: [t(`${count(bestYearN, "major top 8", "major top 8s", true)}`)] });
  }

  // 3. biggest win, else best finish: biggest tier, then the bigger field, then the latest
  const rank = (r: Major) => tiers.indexOf(r.event.tier);
  const biggest = (rs: Major[]) => [...rs].sort((x, y) => rank(x) - rank(y) || (x.placement ?? 99) - (y.placement ?? 99)
    || (y.event.player_count ?? 0) - (x.event.player_count ?? 0) || y.event.start_date.localeCompare(x.event.start_date))[0];
  const on = (r: Major): Part[] => (r.hero ? [t(" on "), heroLink(r.hero)] : []);
  if (wins.length) {
    const b = biggest(wins);
    // a finish at a bigger tier than any win ("reached the final of the World Championships")
    const up = tops.filter((r) => r.placement !== 1 && rank(r) < rank(b));
    const over = up.length ? biggest(up) : null;
    const overPart: Part[] = over ? [t(`, and ${finishVerb(over.placement!)} `), ...evp(over)] : [];
    if (N > 1 && b === brk && !over) {
      // the breakthrough was the biggest win: don't name it twice
      if (wins.length > 1) opener.push([t(`That first win ${active ? "is still" : "stayed"} the biggest of ${num(wins.length)}.`)]);
    } else if (N > 1 && over) {
      opener.push(wins.length === 1
        ? [t(`${Sur} won `), ...evp(b), ...on(b), ...overPart, t(".")]
        : [t(`${Sur} has won ${num(wins.length)} majors, with `), ...evp(b), t(" the biggest"), ...overPart, t(".")]);
    } else if (N > 1) {
      opener.push(wins.length === 1
        ? pick(seed("win"), [
          [t(`${Sur} won `), ...evp(b), ...on(b), t(".")],
          [t(`The one major title is `), ...evp(b), ...(b.hero ? [t(", won on "), heroLink(b.hero)] : []), t(".")],
        ])
        : pick(seed("win"), [
          [t(`${Sur} has won ${num(wins.length)} majors, and the biggest was `), ...evp(b), ...on(b), t(".")],
          [t(`Of ${num(wins.length)} major wins, the biggest is `), ...evp(b), ...(b.hero ? [t(", on "), heroLink(b.hero)] : []), t(".")],
        ]));
    }
    chapters.push({ key: "win", title: wins.length > 1 ? "Biggest win" : "Major win", lead: ev(b), detail: [t(monthYear(b.event.start_date)), ...(b.hero ? [t(" · "), heroLink(b.hero, true)] : [])] });
  } else {
    const b = biggest(tops), p = b.placement!;
    opener.push(p === 2
      ? [t(`${Sur} ${active ? "is still looking for a first major win, and came closest in the final of" : "never won a major, and came closest in the final of"} `), ...evp(b), t(".")]
      : [t(`The best finish ${active ? "so far " : ""}is a ${p <= 4 ? "top 4" : "top 8"} at `), ...evp(b), ...on(b), t(".")]);
    chapters.push({ key: "best", title: "Best finish", lead: ev(b), detail: [t(`${ord(p)} · ${monthYear(b.event.start_date)}`), ...(b.hero ? [t(" · "), heroLink(b.hero, true)] : [])] });
  }

  // signature hero chapter
  if (sig && sigHero && sig.n >= 2) {
    chapters.push({
      key: "hero", title: "Signature hero", lead: heroLink(sigHero, true),
      detail: [t(`${sig.n} of ${N} major top 8s${sig.wins ? `, ${count(sig.wins, "win", "wins", true)}` : ""}`)],
    });
  }

  // rivals: the most played opponent from the matches the page loads
  const rival = (input.rivals ?? [])[0];
  if (rival) {
    const n = rival.w + rival.l + rival.d;
    chapters.push({
      key: "rival", title: "Rival", lead: a(rival.name, `/players/${rival.slug}`),
      detail: [t(`${rival.w}-${rival.l}${rival.d ? `-${rival.d}` : ""} in ${n} matches · `), a("Head to head", `/players/${slug}/vs/${rival.slug}`)],
    });
  }

  // 4. form: majors in the last 90 days
  const recent = majors.filter((r) => daysBetween(r.event.start_date, today) <= FORM_DAYS);
  if (recent.length) {
    const rt = recent.filter((r) => r.placement != null && r.placement <= 8), rw = rt.filter((r) => r.placement === 1);
    const lead = pick(seed("form"), ["In the last three months", "Over the last 90 days", "Since " + month(new Date(Date.parse(today) - FORM_DAYS * 86400000).toISOString().slice(0, 10))]);
    const n = count(recent.length, "major");
    let s: Sentence;
    if (rw.length && rt.length === rw.length && rw.length === 1) s = [t(`${lead}, ${sur} has played ${n} and won one of them, `), ...evp(rw[0]), t(".")];
    else if (rw.length) s = [t(`${lead}, ${sur} has ${count(rt.length, "top 8")} from ${n}, including ${rw.length === 1 ? "a win at " : "wins at "}`),
      ...rw.flatMap((r, i) => [...(i ? [t(i === rw.length - 1 ? " and " : ", ")] : []), ...evp(r)]), t(".")];
    else if (rt.length) s = [t(`${lead}, ${sur} has ${count(rt.length, "top 8")} from ${n}.`)];
    else s = [t(`${lead}, ${sur} has played ${n} without a top 8.`)];
    if (opener.length < 4) opener.push(s);
    const latest = recent[recent.length - 1];
    chapters.push({
      key: "form", title: "Form", lead: ev(latest),
      detail: [t(`${count(rt.length, "top 8", "top 8s", true)} from ${count(recent.length, "major", "majors", true)} in the last 90 days`)],
    });
  } else {
    chapters.push({ key: "form", title: "Form", lead: ev(last), detail: [t(`Last major, ${monthYear(last.event.start_date)}. None in the last 90 days`)] });
  }

  return { game, opener: opener.slice(0, 4), chapters, tops: N, wins: wins.length };
}

