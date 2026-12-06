import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/market-data.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.module.exports = sandbox.exports;
runInContext(compiled, createContext(sandbox));
const { hasFreshCompletedCandle } = sandbox.module.exports;

const interval = 300;
const now = 1_700_000_000;

test("accepts a recently completed candle", () => {
  assert.equal(hasFreshCompletedCandle([{ time: now - 420 }], interval, now), true);
});

test("rejects a completed candle older than the freshness window", () => {
  assert.equal(hasFreshCompletedCandle([{ time: now - 1000 }], interval, now), false);
});

test("rejects data when no candle has completed", () => {
  assert.equal(hasFreshCompletedCandle([{ time: now - 100 }], interval, now), false);
});

test("rejects invalid inputs", () => {
  assert.equal(hasFreshCompletedCandle([], interval, now), false);
  assert.equal(hasFreshCompletedCandle([{ time: now - 400 }], 0, now), false);
  assert.equal(hasFreshCompletedCandle([{ time: now - 400 }], interval, Number.NaN), false);
});
