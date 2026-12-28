import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/multi-timeframe.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.module.exports = sandbox.exports;
runInContext(compiled, createContext(sandbox));
const { analyzeMultiTimeframe } = sandbox.module.exports;
const timeframes = ["W1", "D1", "H4", "H1", "M30", "M15", "M5"];

function research(timeframe, direction) {
  const action = direction === "BULLISH" ? "BUY_BIAS" : direction === "BEARISH" ? "SELL_BIAS" : "WAIT";
  return { timeframe, intelligence: { status: "READY", action }, confluence: { status: "READY", action } };
}

test("weekly anchor and aligned lower timeframes produce a directional bias", () => {
  const result = analyzeMultiTimeframe(timeframes.map(tf => research(tf, "BULLISH")));
  assert.equal(result.status, "READY");
  assert.equal(result.decision, "BUY_BIAS");
  assert.equal(result.anchorTimeframe, "W1");
  assert.equal(result.phase, "ALIGNED");
  assert.equal(result.triggerConfirmed, true);
});

test("neutral or missing intermediate readings are skipped, not treated as disagreement", () => {
  const rows = timeframes.filter(tf => !["H4", "M30"].includes(tf)).map(tf => research(tf, "BULLISH"));
  rows.push(research("H4", "NEUTRAL"));
  const result = analyzeMultiTimeframe(rows);
  assert.equal(result.decision, "BUY_BIAS");
  assert.equal(result.phase, "ALIGNED");
});

test("opposing lower timeframe creates a conflict and blocks permission", () => {
  const directions = ["BULLISH", "BULLISH", "BEARISH", "BULLISH", "BULLISH", "BULLISH", "BULLISH"];
  const result = analyzeMultiTimeframe(timeframes.map((tf, index) => research(tf, directions[index])));
  assert.equal(result.decision, "WAIT");
  assert.equal(result.phase, "CONFLICT");
  assert.ok(result.conflicts.some(value => value.includes("H4")));
});

test("D1 becomes anchor when W1 is neutral", () => {
  const rows = timeframes.map(tf => research(tf, "BULLISH"));
  rows[0] = research("W1", "NEUTRAL");
  const result = analyzeMultiTimeframe(rows);
  assert.equal(result.anchorTimeframe, "D1");
  assert.equal(result.decision, "BUY_BIAS");
});

test("missing M5 trigger prevents final directional permission", () => {
  const rows = timeframes.filter(tf => tf !== "M5").map(tf => research(tf, "BULLISH"));
  const result = analyzeMultiTimeframe(rows);
  assert.equal(result.decision, "WAIT");
  assert.equal(result.phase, "WAITING_FOR_TRIGGER");
});

test("duplicate timeframe input is treated as incomplete", () => {
  const rows = timeframes.map(tf => research(tf, "BULLISH"));
  rows.push(research("M5", "BULLISH"));
  const result = analyzeMultiTimeframe(rows);
  assert.equal(result.status, "INCOMPLETE");
  assert.equal(result.decision, "WAIT");
});
