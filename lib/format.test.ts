import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtDate, fmtDay, fmtMonth, fmtDateRange, fmtNum } from "./format.ts";

test("fmtDate", () => {
  assert.equal(fmtDate("2026-12-13"), "13 Dec 2026");
  assert.equal(fmtDate("2026-01-05T23:30:00Z"), "5 Jan 2026");
  assert.equal(fmtDate(null), "");
  assert.equal(fmtDay("2026-12-13"), "13 Dec");
  assert.equal(fmtMonth("2026-12-13"), "Dec 2026");
});

test("fmtDateRange", () => {
  assert.equal(fmtDateRange("2026-12-11", "2026-12-13"), "11-13 Dec 2026");
  assert.equal(fmtDateRange("2026-11-30", "2026-12-02"), "30 Nov-2 Dec 2026");
  assert.equal(fmtDateRange("2026-12-30", "2027-01-01"), "30 Dec 2026-1 Jan 2027");
  assert.equal(fmtDateRange("2026-12-13", "2026-12-13"), "13 Dec 2026");
  assert.equal(fmtDateRange("2026-12-13", null), "13 Dec 2026");
});

test("fmtNum", () => {
  assert.equal(fmtNum(12345), "12,345");
  assert.equal(fmtNum(null), "");
});
