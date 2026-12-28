// Lookups a page can't do without. supabase-js returns { data: null, error } instead of throwing, so a
// timeout looks the same as "no such row": pages turned it into a 404 or a page of zeros, and the CDN
// kept it. must() throws instead. ISR then keeps the last good page; a page never rendered gives a 500.
// Optional side panels use safe() from lib/summary.ts.

type Failure = { code?: string; message?: string };

/** Errors that mean "nothing there", not "the database failed": a malformed id or value in the URL
 *  (Postgres class 22) and a page number past the end of the list. */
export const isEmptyResult = (e: Failure) => /^22/.test(e.code ?? "") || e.code === "PGRST103";

/** Await a Supabase query and throw if it failed. */
export async function must<T extends { error: unknown }>(q: PromiseLike<T>, label: string): Promise<T> {
  const r = await q;
  const e = r.error as Failure | null;
  if (e && !isEmptyResult(e)) throw new Error(`${label}: ${e.code ?? ""} ${e.message ?? "failed"}`.trim());
  return r;
}
