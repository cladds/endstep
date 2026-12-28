import { test } from "node:test";
import assert from "node:assert/strict";
import { must } from "./must.ts";

const r = (data: unknown, code?: string) => Promise.resolve({ data, error: code ? { code, message: "m" } : null });

test("must throws on a failed query and passes clean results through", async () => {
  await assert.rejects(must(r(null, "57014"), "event"), /event: 57014 m/);
  await assert.rejects(must(r(null, "PGRST202"), "event"));
  await assert.rejects(must(Promise.resolve({ data: null, error: { message: "fetch failed" } }), "event"), /fetch failed/);
  assert.equal((await must(r(null), "event")).data, null);
  assert.deepEqual((await must(r([]), "events")).data, []);
});
test("a malformed id or a page past the end is an empty result, not a failure", async () => {
  assert.equal((await must(r(null, "22P02"), "deck")).data, null);
  assert.equal((await must(r(null, "PGRST103"), "events")).data, null);
});
