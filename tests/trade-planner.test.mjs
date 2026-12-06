import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/trade-planner.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.module.exports = sandbox.exports;
runInContext(compiled, createContext(sandbox));
const { buildTradePlan } = sandbox.module.exports;

function makeInput(overrides = {}) {
  const candles = Array.from({ length: 200 }, (_, index) => ({
    time: 1_700_000_000 + index * 300,
    open: 99.5,
    high: 100.5,
    low: 99,
    close: 100,
    volume: null,
  }));
  return {
    candles,
    indicators: {
      status: "READY",
      ema20: 100, ema50: 99, ema200: 98,
      rsi14: 55, macd: 1, macdSignal: 0.5,
      macdHistogram: 0.5, atr14: 1, adx14: 25,
    },
    smc: {
      status: "READY",
      trend: "BULLISH",
      structure: [],
      fairValueGaps: [{
        direction: "BULLISH", top: 99, bottom: 98,
        midpoint: 98.5, time: 1_700_050_000, mitigated: false,
      }],
      liquiditySweeps: [],
      orderBlocks: [],
      swingHighs: [99.5, 102, 104],
      swingLows: [97],
    },
    fibonacci: {
      status: "INSUFFICIENT_DATA",
      direction: "UNKNOWN",
      retracementStatus: "UNAVAILABLE",
      retracementDepth: null,
      swingLow: null, swingHigh: null, currentPrice: null,
      levels: [], nearestLevel: null, distanceToNearest: null,
      message: "Unavailable",
    },
    multiTimeframe: {
      generatedAt: Date.now(), status: "READY", bias: "BULLISH", decision: "BUY_BIAS",
      phase: "ALIGNED", higherTimeframeAgreement: 3, setupTimeframeAgreement: 2,
      triggerConfirmed: true, rows: [], warnings: [], explanation: "Aligned.",
    },
    confluence: {
      status: "READY", bias: "BULLISH", action: "BUY_BIAS",
      confirmedCategories: 3, bullishCategories: 3, bearishCategories: 0,
      strength: "STRONG", categories: [], warnings: [],
      explanation: "Three independent categories agree.",
    },
    ...overrides,
  };
}

test("trade planner fails closed when confluence is WAIT", () => {
  const input = makeInput({
    confluence: {
      status: "READY", bias: "NEUTRAL", action: "WAIT",
      confirmedCategories: 2, bullishCategories: 1, bearishCategories: 1,
      strength: "WEAK", categories: [], warnings: [],
      explanation: "Conflicting evidence.",
    },
  });
  const result = buildTradePlan(input);
  assert.equal(result.status, "NO_VALID_SETUP");
  assert.equal(result.direction, "NONE");
  assert.equal(result.stopLoss, null);
});

test("trade planner rejects historical targets already crossed by price", () => {
  const input = makeInput({
    smc: {
      ...makeInput().smc,
      swingHighs: [99.5, 100],
    },
  });
  const result = buildTradePlan(input);
  assert.equal(result.status, "NO_VALID_SETUP");
  assert.equal(result.targets.length, 0);
  assert.match(result.reason, /targets do not provide/);
});

test("trade planner creates a bounded plan only with a future structural target", () => {
  const result = buildTradePlan(makeInput());
  assert.equal(result.status, "WAITING_FOR_ENTRY");
  assert.equal(result.direction, "LONG");
  assert.ok(result.entryZone.low >= 98);
  assert.ok(result.entryZone.high <= 99);
  assert.ok(result.stopLoss < result.entryZone.low);
  assert.equal(result.targets.length, 2);
  assert.ok(result.targets[0].price > 100);
  assert.ok(result.targets[0].rewardRisk >= 1.5);
});


test("trade planner fails closed when six-timeframe research has not been run", () => {
  const result = buildTradePlan(makeInput({ multiTimeframe: null }));
  assert.equal(result.status, "NO_VALID_SETUP");
  assert.equal(result.direction, "NONE");
  assert.match(result.reason, /has not been run/);
});

test("trade planner fails closed when the M5 trigger is not confirmed", () => {
  const input = makeInput({ multiTimeframe: { ...makeInput().multiTimeframe, triggerConfirmed: false, phase: "WAITING_FOR_TRIGGER", decision: "WAIT" } });
  const result = buildTradePlan(input);
  assert.equal(result.status, "NO_VALID_SETUP");
  assert.equal(result.direction, "NONE");
});

test("trade planner fails closed when multi-timeframe research is stale", () => {
  const input = makeInput({ multiTimeframe: { ...makeInput().multiTimeframe, generatedAt: Date.now() - 180_000 } });
  const result = buildTradePlan(input);
  assert.equal(result.status, "NO_VALID_SETUP");
  assert.match(result.reason, /older than two minutes/);
});

test("trade planner fails closed when multi-timeframe direction conflicts with confluence", () => {
  const input = makeInput({ multiTimeframe: { ...makeInput().multiTimeframe, decision: "SELL_BIAS", bias: "BEARISH" } });
  const result = buildTradePlan(input);
  assert.equal(result.status, "NO_VALID_SETUP");
});
