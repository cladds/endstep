// Runs in a tab on the source site. Pulls jobs from the local scrape server, fetches each page
// same-origin, parses it with PARSERS[type], posts the result. One page every DELAY ms.
// Stop with: window.__scrape.stop = true. Limit job types: localStorage.scrapeTypes = "event,coverage"
(() => {
  const SERVER = "http://localhost:8787";
  const DELAY = Number(localStorage.getItem("scrapeDelay") ?? 4000);
  if (window.__scrape?.running) return console.log("scrape worker already running");
  const st = (window.__scrape = { running: true, stop: false, done: 0, errors: 0, last: null, types: localStorage.getItem("scrapeTypes") });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = (path, data) => fetch(SERVER + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  (async () => {
    while (!st.stop) {
      let job;
      try { job = await (await fetch(`${SERVER}/job${st.types ? `?types=${st.types}` : ""}`)).json(); }
      catch { await sleep(30000); continue; }               // server not up yet
      if (job.done) { await sleep(60000); continue; }        // queue empty, wait for more
      st.last = job.url;
      try {
        const r = await fetch(job.url, { credentials: "omit" });
        if (r.status === 403 || r.status === 429) {          // slow right down and retry later
          await post("/result", { id: job.id, error: `${r.status}`, retry: true });
          st.errors++; await sleep(300000); continue;
        }
        if (!r.ok) { await post("/result", { id: job.id, error: `${r.status}` }); st.errors++; }
        else {
          const doc = new DOMParser().parseFromString(await r.text(), "text/html");
          const out = PARSERS[job.type](doc, job);
          await post("/result", { id: job.id, data: out.data, discover: out.discover ?? [] });
          st.done++;
        }
      } catch (e) {
        await post("/result", { id: job.id, error: String(e).slice(0, 200), retry: true }); st.errors++;
      }
      await sleep(DELAY);
    }
    st.running = false;
  })();
  console.log("scrape worker started");
})();
