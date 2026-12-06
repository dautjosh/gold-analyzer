import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/fibonacci.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.module.exports = sandbox.exports;
runInContext(compiled, createContext(sandbox));
const { analyzeFibonacci } = sandbox.module.exports;

function makeCandles(count = 120) {
  const candles = [];
  let previous = 2650;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 4) * 5 + Math.sin(i / 11) * 8;
    const close = 2650 + i * 0.18 + wave;
    const open = previous;
    const high = Math.max(open, close) + 1.5 + (i % 4) * 0.2;
    const low = Math.min(open, close) - 1.3 - (i % 3) * 0.2;
    candles.push({
      time: 1_700_000_000 + i * 300,
      open,
      high,
      low,
      close,
    });
    previous = close;
  }
  return candles;
}

test("Fibonacci fails closed when history is insufficient", () => {
  const result = analyzeFibonacci(makeCandles(30));
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.equal(result.direction, "UNKNOWN");
  assert.equal(result.retracementStatus, "UNAVAILABLE");
  assert.equal(result.levels.length, 0);
});

test("Fibonacci rejects duplicate timestamps", () => {
  const candles = makeCandles();
  candles[60] = { ...candles[60], time: candles[59].time };
  const result = analyzeFibonacci(candles);
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.match(result.message, /Duplicate or out-of-order/);
});

test("Fibonacci rejects out-of-order timestamps instead of sorting them", () => {
  const candles = makeCandles();
  [candles[60], candles[61]] = [candles[61], candles[60]];
  const result = analyzeFibonacci(candles);
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.match(result.message, /Duplicate or out-of-order/);
});

test("Fibonacci returns finite ordered retracement levels for a valid swing", () => {
  const result = analyzeFibonacci(makeCandles());
  assert.equal(result.status, "READY");
  assert.ok(result.swingLow > 0);
  assert.ok(result.swingHigh > result.swingLow);
  assert.equal(result.levels.length, 4);
  for (const level of result.levels) {
    assert.ok(Number.isFinite(level.price));
    assert.ok(level.price > result.swingLow);
    assert.ok(level.price < result.swingHigh);
  }
  assert.ok(result.retracementDepth >= 0 && result.retracementDepth <= 1);
});
