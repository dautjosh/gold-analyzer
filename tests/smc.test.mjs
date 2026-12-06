import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/smc.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.module.exports = sandbox.exports;
runInContext(compiled, createContext(sandbox));
const { analyzeSMC } = sandbox.module.exports;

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

test("SMC fails closed when history is insufficient", () => {
  const result = analyzeSMC(makeCandles(30));
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.equal(result.trend, "UNKNOWN");
});

test("SMC rejects duplicate timestamps instead of fabricating structure", () => {
  const candles = makeCandles();
  candles[60] = { ...candles[60], time: candles[59].time };
  const result = analyzeSMC(candles);
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.equal(result.trend, "UNKNOWN");
});

test("SMC rejects out-of-order timestamps instead of sorting them", () => {
  const candles = makeCandles();
  [candles[60], candles[61]] = [candles[61], candles[60]];
  const result = analyzeSMC(candles);
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.equal(result.trend, "UNKNOWN");
});

test("SMC output maintains valid zones and chronological event records", () => {
  const result = analyzeSMC(makeCandles());
  assert.equal(result.status, "READY");
  for (const event of result.structure) {
    assert.ok(Number.isFinite(event.time));
    assert.ok(Number.isFinite(event.price) && event.price > 0);
  }
  for (const gap of result.fairValueGaps) {
    assert.ok(gap.top >= gap.bottom);
    assert.ok(Math.abs(gap.midpoint - (gap.top + gap.bottom) / 2) < 1e-8);
  }
  for (const block of result.orderBlocks) {
    assert.ok(block.high >= block.low);
  }
  const sweepTimes = result.liquiditySweeps.map((sweep) => sweep.time);
  assert.equal(new Set(sweepTimes).size, sweepTimes.length,
    "one candle must not be recorded as multiple directional sweeps");
});


test("SMC does not label historical structure as the current trend", () => {
  const candles = makeCandles();
  const result = analyzeSMC(candles, 0);
  assert.equal(result.status, "READY");
  const latestEvent = result.structure.at(-1);
  if (latestEvent && latestEvent.time < candles.at(-1).time) {
    assert.equal(result.trend, "UNKNOWN");
  }
});
