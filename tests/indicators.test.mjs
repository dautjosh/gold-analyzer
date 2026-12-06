import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/indicators.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.module.exports = sandbox.exports;
runInContext(compiled, createContext(sandbox));
const { calculateIndicators } = sandbox.module.exports;

function makeCandles(count = 240) {
  const candles = [];
  let previous = 2650;
  for (let i = 0; i < count; i++) {
    const close = 2650 + i * 0.12 + Math.sin(i / 5) * 3;
    const open = previous;
    candles.push({
      time: 1_700_000_000 + i * 300,
      open,
      high: Math.max(open, close) + 1.2,
      low: Math.min(open, close) - 1.1,
      close,
      volume: null,
    });
    previous = close;
  }
  return candles;
}

test("indicators calculate finite values from valid candle history", () => {
  const result = calculateIndicators(makeCandles());
  assert.equal(result.status, "READY");
  for (const [key, value] of Object.entries(result)) {
    if (key !== "status") assert.ok(Number.isFinite(value), key);
  }
});

test("indicators fail closed instead of silently dropping malformed candles", () => {
  const candles = makeCandles();
  candles[100] = { ...candles[100], high: candles[100].low - 1 };
  const result = calculateIndicators(candles);
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.equal(result.ema200, null);
});

test("indicators reject out-of-order timestamps instead of sorting them", () => {
  const candles = makeCandles();
  [candles[100], candles[101]] = [candles[101], candles[100]];
  const result = calculateIndicators(candles);
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.equal(result.ema200, null);
});

test("indicators reject duplicate timestamps", () => {
  const candles = makeCandles();
  candles[100] = { ...candles[100], time: candles[99].time };
  const result = calculateIndicators(candles);
  assert.equal(result.status, "INSUFFICIENT_DATA");
});
