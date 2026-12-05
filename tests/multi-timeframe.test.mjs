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

const timeframes = ["D1", "H4", "H1", "M30", "M15", "M5"];

function research(timeframe, direction) {
  const action = direction === "BULLISH" ? "BUY_BIAS" :
    direction === "BEARISH" ? "SELL_BIAS" : "WAIT";
  return {
    timeframe,
    intelligence: { status: "READY", action },
    confluence: { status: "READY", action },
  };
}

test("six aligned timeframes produce a qualified directional research bias", () => {
  const result = analyzeMultiTimeframe(timeframes.map(tf => research(tf, "BULLISH")));
  assert.equal(result.status, "READY");
  assert.equal(result.decision, "BUY_BIAS");
  assert.equal(result.phase, "ALIGNED");
  assert.equal(result.higherTimeframeAgreement, 3);
  assert.equal(result.setupTimeframeAgreement, 2);
  assert.equal(result.triggerConfirmed, true);
});

test("missing timeframe evidence forces WAIT", () => {
  const result = analyzeMultiTimeframe(timeframes.slice(0, 5).map(tf => research(tf, "BULLISH")));
  assert.equal(result.status, "INCOMPLETE");
  assert.equal(result.decision, "WAIT");
  assert.equal(result.phase, "INSUFFICIENT_DATA");
});

test("conflicting higher timeframe evidence forces WAIT", () => {
  const directions = ["BULLISH", "BEARISH", "BULLISH", "BULLISH", "BULLISH", "BULLISH"];
  const result = analyzeMultiTimeframe(timeframes.map((tf, index) => research(tf, directions[index])));
  assert.equal(result.decision, "WAIT");
  assert.equal(result.phase, "CONFLICT");
});

test("duplicate timeframe input is treated as incomplete and forces WAIT", () => {
  const rows = timeframes.map(tf => research(tf, "BULLISH"));
  rows.push(research("M5", "BULLISH"));
  const result = analyzeMultiTimeframe(rows);
  assert.equal(result.status, "INCOMPLETE");
  assert.equal(result.decision, "WAIT");
  assert.ok(result.warnings.some(warning => warning.includes("Duplicate timeframe")));
});

test("an unconfirmed M5 trigger prevents an entry bias", () => {
  const rows = timeframes.map(tf => research(tf, "BULLISH"));
  rows[5] = research("M5", "NEUTRAL");
  const result = analyzeMultiTimeframe(rows);
  assert.equal(result.decision, "WAIT");
  assert.equal(result.phase, "WAITING_FOR_TRIGGER");
});
