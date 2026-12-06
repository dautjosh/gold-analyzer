import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/market-intelligence.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.module.exports = sandbox.exports;
runInContext(compiled, createContext(sandbox));
const { analyzeMarket } = sandbox.module.exports;

test("market intelligence mirrors the single confluence decision", () => {
  const confluence = {
    status: "READY",
    bias: "BULLISH",
    action: "BUY_BIAS",
    strength: "STRONG",
    confirmedCategories: 3,
    bullishCategories: 3,
    bearishCategories: 0,
    categories: [
      { name: "Trend", direction: "BULLISH", detail: "Aligned trend." },
      { name: "Momentum", direction: "BULLISH", detail: "Momentum agrees." },
      { name: "Smart Money", direction: "BULLISH", detail: "Recent structure break." },
      { name: "Fibonacci", direction: "NEUTRAL", detail: "No confirmed rejection." },
      { name: "Price Action", direction: "NEUTRAL", detail: "No pattern." },
    ],
    warnings: ["A separate entry trigger is still required."],
    explanation: "Three independent categories support bullish bias.",
  };

  const result = analyzeMarket({ confluence });
  assert.equal(result.status, "READY");
  assert.equal(result.bias, confluence.bias);
  assert.equal(result.action, confluence.action);
  assert.equal(result.strength, confluence.strength);
  assert.equal(result.bullishEvidence.length, 3);
  assert.equal(result.bearishEvidence.length, 0);
  assert.equal(result.warnings.join("|"), confluence.warnings.join("|"));
  assert.equal(result.explanation, confluence.explanation);
});

test("market intelligence returns WAIT when confluence is unavailable", () => {
  const result = analyzeMarket({
    confluence: { status: "INSUFFICIENT_DATA" },
  });
  assert.equal(result.status, "INSUFFICIENT_DATA");
  assert.equal(result.bias, "NEUTRAL");
  assert.equal(result.action, "WAIT");
  assert.equal(result.strength, "UNAVAILABLE");
});
