import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

test("only components/Link.tsx imports next/link (viewport prefetch stays off)", () => {
  const files = ["app", "components", "lib"].flatMap((d) => (readdirSync(d, { recursive: true }) as string[]).map((f) => `${d}/${f}`)).filter((f) => /\.tsx?$/.test(f));
  const bad = files.filter((f) => f !== "components/Link.tsx" && !f.endsWith(".test.ts") && /from ["']next\/link["']/.test(readFileSync(f, "utf8")));
  assert.deepEqual(bad, []);
});
