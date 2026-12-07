import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/confluence.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.module.exports = sandbox.exports;
runInContext(compiled, createContext(sandbox));
const { analyzeConfluence } = sandbox.module.exports;

test("a recent liquidity sweep alone is contextual, not directional SMC confirmation", () => {
  const start = 1_700_000_000;
  const candles = Array.from({ length: 200 }, (_, index) => ({
    time: start + index * 300,
    open: 2650,
    high: 2650.3,
    low: 2649.8,
    close: 2650.1,
  }));
  const currentTime = candles.at(-1).time + 60;

  const result = analyzeConfluence({
    candles,
    indicators: {
      status: "READY",
      ema20: 2650,
      ema50: 2650,
      ema200: 2650,
      rsi14: 50,
      macd: 0,
      macdSignal: 0,
      macdHistogram: 0,
      atr14: 1,
    },
    smc: {
      status: "READY",
      trend: "UNKNOWN",
      structure: [],
      fairValueGaps: [],
      liquiditySweeps: [{
        direction: "BULLISH",
        level: 2650,
        time: currentTime - 60,
        wick: 2650.4,
      }],
      orderBlocks: [],
      swingHighs: [],
      swingLows: [],
    },
    fibonacci: {
      status: "INSUFFICIENT_DATA",
      direction: "UNKNOWN",
      retracementStatus: "UNAVAILABLE",
      retracementDepth: null,
      swingLow: null,
      swingHigh: null,
      currentPrice: null,
      levels: [],
      nearestLevel: null,
      distanceToNearest: null,
      message: "Unavailable",
    },
    currentTime,
    timeframe: "M5",
  });

  const smartMoney = result.categories.find((category) => category.name === "Smart Money");
  assert.equal(smartMoney?.direction, "NEUTRAL");
  assert.equal(result.bullishCategories, 0);
  assert.equal(result.action, "WAIT");
  assert.match(smartMoney?.detail ?? "", /contextual evidence/i);
});


test("two independent agreeing categories produce a moderate directional bias, not a trade entry", () => {
  const start = 1_700_000_000;
  const candles = Array.from({ length: 200 }, (_, index) => ({
    time: start + index * 300,
    open: 2650,
    high: 2651,
    low: 2649,
    close: 2650.5,
  }));
  candles[198] = { ...candles[198], open: 2651, high: 2651.2, low: 2649.5, close: 2649.8 };
  candles[199] = { ...candles[199], open: 2649.7, high: 2652, low: 2649.6, close: 2651.5 };
  const currentTime = candles.at(-1).time + 60;
  const result = analyzeConfluence({
    candles,
    indicators: {
      status: "READY", ema20: 2652, ema50: 2651, ema200: 2650,
      rsi14: 50, macd: 0, macdSignal: 0, macdHistogram: 0, atr14: 1,
    },
    smc: {
      status: "READY", trend: "UNKNOWN", structure: [], fairValueGaps: [],
      liquiditySweeps: [], orderBlocks: [], swingHighs: [], swingLows: [],
    },
    fibonacci: {
      status: "INSUFFICIENT_DATA", direction: "UNKNOWN",
      retracementStatus: "UNAVAILABLE", retracementDepth: null,
      swingLow: null, swingHigh: null, currentPrice: null, levels: [],
      nearestLevel: null, distanceToNearest: null, message: "Unavailable",
    },
    currentTime, timeframe: "M5",
  });

  assert.equal(result.bias, "BULLISH");
  assert.equal(result.action, "BUY_BIAS");
  assert.equal(result.strength, "MODERATE");
  assert.equal(result.confirmedCategories, 2);
  assert.match(result.explanation, /not an entry signal/i);
});
