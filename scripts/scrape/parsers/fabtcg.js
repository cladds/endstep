// fabtcg.com page parsers. Each takes (document, job) and returns { data, discover }.
// discover = more pages to queue: [{ url, type, meta }].
const PARSERS = (() => {
  const txt = (e) => (e?.innerText ?? e?.textContent ?? "").replace(/\s+/g, " ").trim();
  const flagOf = (el) => [...(el?.querySelector("i.flag")?.classList ?? [])].find((c) => c !== "flag") ?? null;
  const abs = (p) => new URL(p, location.origin).href;
  const rows = (t) => [...t.querySelectorAll("tr")].map((r) => [...r.children].map(txt));
  const side = (c) => (c ? { name: txt(c.querySelector("strong")), country: flagOf(c), hero: txt(c.querySelector(".player-text span")), won: !!c.querySelector(".winner") } : null);

  return {
    // /organised-play/<year>/<event>/  -> prize tables, coverage links
    event(doc, job) {
      const prizes = [...doc.querySelectorAll("table")].filter((t) => /\$/.test(txt(t))).map((t) => {
        let h = t, heading = "";
        for (let i = 0; i < 60 && h && !heading; i++) {
          h = h.previousElementSibling ?? h.parentElement;
          const hh = h?.matches?.("h2,h3,h4") ? h : h?.querySelector?.("h2,h3,h4");
          if (hh && !/prize/i.test(txt(hh))) heading = txt(hh);
        }
        return { heading, rows: rows(t) };
      });
      const coverage = [...new Set([...doc.querySelectorAll('a[href*="/coverage/"]')].map((a) => new URL(a.href).pathname.replace(/^\/en/, "").split("/")[2]).filter(Boolean))];
      return {
        data: { title: txt(doc.querySelector("h1")), prizes, coverage },
        discover: coverage.map((slug) => ({ url: abs(`/coverage/${slug}/`), type: "coverage", meta: { slug, event: job.url } })),
      };
    },

    // /coverage/<slug>/  -> round list; queue final Swiss standings and every round's results
    coverage(doc, job) {
      const slug = job.meta.slug;
      const rounds = [...doc.querySelectorAll("table tr")].slice(1).map((tr) => {
        const n = (sel, re) => Number(tr.querySelector(sel)?.getAttribute("href")?.match(re)?.[1]) || null;
        return { name: txt(tr.children[0]), standings: n('a[href*="/standings/"]', /standings\/(\d+)/), results: n('a[href*="/results/"]', /results\/(\d+)/) };
      });
      const lastStand = Math.max(0, ...rounds.map((r) => r.standings ?? 0));
      const discover = [];
      if (lastStand) discover.push({ url: abs(`/coverage/${slug}/standings/${lastStand}/`), type: "standings", meta: { slug, round: lastStand } });
      for (const r of rounds) if (r.results) discover.push({ url: abs(`/coverage/${slug}/results/${r.results}/`), type: "results", meta: { slug, round: r.results, name: r.name, stage: r.results > lastStand ? "top_cut" : "swiss" } });
      return { data: { slug, title: txt(doc.querySelector("h1,h2")), rounds, lastStand, event: job.meta.event }, discover };
    },

    // /coverage/<slug>/standings/<n>/
    standings(doc) {
      return {
        data: [...doc.querySelectorAll("table tr")].slice(1).map((tr) => ({
          rank: Number(txt(tr.querySelector(".rank") ?? tr.children[0])) || null,
          country: flagOf(tr),
          name: txt(tr.querySelector(".player-name")),
          hero: txt(tr.querySelector(".hero-name")),
          wins: txt(tr.querySelector(".wins")),
          raw: [...tr.children].map(txt),
        })).filter((r) => r.name),
      };
    },

    // /decklists/<slug>/  -> same shape the deck importer reads: { u, s: [[section, [[qty, name, printing]]]] }
    decklist(doc, job) {
      // the page shows the list twice; the visual view has printing links. Each card belongs to the
      // nearest ancestor box that has its own <h3> section heading.
      const order = [], bySection = new Map();
      for (const c of doc.querySelectorAll(".card-name")) {
        const link = c.parentElement?.querySelector("a.fab-js-card");
        if (!link) continue;
        let box = c.parentElement, h = null;
        while (box && !(h = [...box.children].find((x) => x.tagName === "H3"))) box = box.parentElement;
        const section = h ? txt(h).replace(/\s*\(\d+\)$/, "") : "Cards";
        const key = section.toLowerCase();
        if (!bySection.has(key)) { bySection.set(key, [section, []]); order.push(key); }
        const qty = Number(txt(c.querySelector("span")).replace(/x$/i, "")) || 1;
        bySection.get(key)[1].push([qty, txt(c).replace(/^\d+x\s*/i, ""), (link.getAttribute("href") ?? "").split("/").filter(Boolean).at(-1) ?? null]);
      }
      const sections = order.map((k) => bySection.get(k));
      return { data: { u: job.meta?.slug ?? new URL(job.url).pathname.split("/").filter(Boolean).at(-1), s: sections } };
    },

    // /coverage/<slug>/results/<n>/
    results(doc) {
      return {
        data: [...doc.querySelectorAll("table tr")].slice(1).map((tr) => ({
          table: Number(txt(tr.children[0])) || null,
          a: side(tr.querySelector(".player-1-cell")),
          b: side(tr.querySelector(".player-2-cell")),
        })).filter((m) => m.a?.name),
      };
    },
  };
})();
