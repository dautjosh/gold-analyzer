import type { Candle, IndicatorResult } from "./indicators";
import { selectAdaptiveStrategy } from "./strategy-selector";
import type { SMCAnalysis } from "./smc";
import type { FibonacciAnalysis } from "./fibonacci";
import type { MultiTimeframeAnalysis } from "./multi-timeframe";

export type FallbackResearch = {
  setupType: string;
  decision: "BUY" | "SELL" | "WAIT";
  confidence: number;
  strategy: "SCALP" | "SWING";
  entryLow: number;
  entryHigh: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  takeProfit3: number;
  marketRegime: string;
  timeframeRead: string;
  bullishCase: string;
  bearishCase: string;
  rationale: string;
  confirmations: string[];
  missingConfirmations: string[];
  invalidation: string;
  nextChecks: string[];
  risks: string[];
  source: "RULE_BASED_FALLBACK";
};

export function buildFallbackResearch(input: {
  candles: Candle[];
  indicators: IndicatorResult;
  smc: SMCAnalysis;
  fibonacci: FibonacciAnalysis;
  strategy: "SCALP" | "SWING";
  regime: string;
  maxSignalAgeSeconds?: number;
  multiTimeframe?: MultiTimeframeAnalysis | null;
  nowMs?: number;
}): FallbackResearch {
  const { candles, indicators, smc, fibonacci, strategy, regime } = input;
  const latest = candles.at(-1);
  const atr = indicators.atr14;
  const empty = (reason: string): FallbackResearch => ({
    setupType: "WAIT_FOR_CONFIRMATION", decision: "WAIT", confidence: 25,
    strategy, entryLow: 0, entryHigh: 0, stopLoss: 0, takeProfit1: 0, takeProfit2: 0, takeProfit3: 0,
    marketRegime: regime, timeframeRead: "Rule-based assessment from the selected chart only.",
    bullishCase: "No sufficiently strong bullish combination is confirmed.",
    bearishCase: "No sufficiently strong bearish combination is confirmed.",
    rationale: reason, confirmations: [], missingConfirmations: ["A fresh directional trigger and supporting price structure."],
    invalidation: "No trade plan is active while the decision is WAIT.",
    nextChecks: ["Wait for a completed candle to confirm direction.", "Re-run research after fresh market data arrives."],
    risks: ["This deterministic fallback is not an AI forecast and has not been validated as a profitable strategy."],
    source: "RULE_BASED_FALLBACK",
  });

  if (!latest || candles.length < 50 || indicators.status !== "READY" || !Number.isFinite(atr) || !atr || atr <= 0 || smc.status !== "READY") {
    return empty("Insufficient valid completed-candle data, ATR or market structure. No entry levels are issued.");
  }

  const selection = selectAdaptiveStrategy({
    candles, atr, smc, fibonacci, regime,
    maxSignalAgeSeconds: input.maxSignalAgeSeconds,
  });
  if (selection.selected === "WAIT_FOR_CONFIRMATION") {
    return { ...empty(selection.explanation), setupType: selection.selected };
  }

  const mtf = input.multiTimeframe;
  const nowMs = input.nowMs ?? Date.now();
  const rows = mtf?.rows ?? [];
  const required = ["D1", "H4", "H1", "M30", "M15", "M5"];
  const freshMtf = !!mtf && mtf.status === "READY" &&
    Number.isFinite(mtf.generatedAt) && nowMs >= mtf.generatedAt &&
    nowMs - mtf.generatedAt <= 120_000 &&
    rows.length === 6 && new Set(rows.map(row => row.timeframe)).size === 6 &&
    required.every(tf => rows.some(row => row.timeframe === tf));
  if (!freshMtf) {
    return { ...empty("A fresh, complete multi-timeframe scan is missing. The local fallback will not issue a directional setup from one chart alone."), missingConfirmations: ["Fresh D1/H4/H1, M30/M15 and M5 readings are required for a local fallback entry."], timeframeRead: "Multi-timeframe confirmation unavailable; WAIT is the safe default." };
  }

  const current = latest.close;
  const recentPatterns = selection.patterns;
  const latestSweep = smc.liquiditySweeps.at(-1);
  const maxAge = input.maxSignalAgeSeconds ?? Number.POSITIVE_INFINITY;
  const sweepFresh = !!latestSweep && latest.time >= latestSweep.time && latest.time - latestSweep.time <= maxAge;
  const bullish = recentPatterns.some(p => p.direction === "BULLISH");
  const bearish = recentPatterns.some(p => p.direction === "BEARISH");
  const bullishSweep = sweepFresh && latestSweep?.direction === "BULLISH";
  const bearishSweep = sweepFresh && latestSweep?.direction === "BEARISH";
  const bullishTrend = smc.trend === "BULLISH" && selection.candidates.some(c => c.name === "TREND_PULLBACK");
  const bearishTrend = smc.trend === "BEARISH" && selection.candidates.some(c => c.name === "TREND_PULLBACK");
  const bullishFib = fibonacci.status === "READY" && fibonacci.direction === "BULLISH" && fibonacci.retracementStatus === "RETRACING";
  const bearishFib = fibonacci.status === "READY" && fibonacci.direction === "BEARISH" && fibonacci.retracementStatus === "RETRACING";
  const bullScore = Number(bullish) + Number(bullishSweep) * 2 + Number(bullishTrend) + Number(bullishFib);
  const bearScore = Number(bearish) + Number(bearishSweep) * 2 + Number(bearishTrend) + Number(bearishFib);
  const decision = bullScore >= 2 && bullScore > bearScore ? "BUY" : bearScore >= 2 && bearScore > bullScore ? "SELL" : "WAIT";
  if (decision === "WAIT") {
    return { ...empty("The strategy selector found a candidate, but independent directional evidence is mixed or too weak. Wait for confirmation."), setupType: selection.selected };
  }

  const direction = decision === "BUY" ? "BULLISH" : "BEARISH";
  const macroRows = rows.filter(row => row.role === "MACRO");
  const setupRows = rows.filter(row => row.role === "SETUP");
  const macroAgree = macroRows.filter(row => row.direction === direction).length;
  const setupAgree = setupRows.filter(row => row.direction === direction).length;
  const macroOpposes = macroRows.some(row => row.direction !== "NEUTRAL" && row.direction !== direction);
  const trigger = rows.find(row => row.timeframe === "M5");
  const triggerAgrees = trigger?.direction === direction;
  const timeframeConfirmed = strategy === "SCALP"
    ? macroAgree >= 1 && setupAgree >= 1 && triggerAgrees && !macroOpposes
    : macroAgree >= 2 && setupAgree >= 1 && !macroOpposes;
  if (!timeframeConfirmed) {
    const need = strategy === "SCALP"
      ? "Scalping needs one aligned higher timeframe, one aligned setup timeframe and an aligned M5 trigger."
      : "Swing needs two aligned higher timeframes and one aligned M30/M15 setup timeframe.";
    return { ...empty(need + " Current readings do not meet that minimum."), setupType: selection.selected, timeframeRead: "Fresh multi-timeframe data received, but directional confirmation is incomplete.", missingConfirmations: [need], confirmations: rows.filter(row => row.direction === direction).map(row => row.timeframe + ": " + row.reason).slice(0, 4) };
  }

  const confirmations = [
    ...recentPatterns.filter(p => p.direction === (decision === "BUY" ? "BULLISH" : "BEARISH")).map(p => p.detail),
    ...(decision === "BUY" && bullishSweep || decision === "SELL" && bearishSweep ? ["A recent liquidity sweep supports the selected direction."] : []),
    ...(decision === "BUY" && bullishTrend || decision === "SELL" && bearishTrend ? ["Recent market structure supports the selected direction."] : []),
    ...(decision === "BUY" && bullishFib || decision === "SELL" && bearishFib ? ["Fibonacci retracement context agrees with the selected direction."] : []),
    (strategy === "SCALP" ? "Scalp" : "Swing") + " multi-timeframe confirmation passed.",
  ].slice(0, 6);
  if (confirmations.length < 2) return { ...empty("Fewer than two supporting observations remain after direction checks. No entry levels are issued."), setupType: selection.selected };

  const entryMid = decision === "BUY" ? current - atr * 0.2 : current + atr * 0.2;
  const entryLow = entryMid - atr * 0.08;
  const entryHigh = entryMid + atr * 0.08;
  const risk = atr * 1.5;
  const stopLoss = decision === "BUY" ? entryMid - risk : entryMid + risk;
  const directionSign = decision === "BUY" ? 1 : -1;
  const targets = [1.5, 2.25, 3].map(r => entryMid + directionSign * risk * r);
  const round = (n: number) => Number(n.toFixed(2));
  const priceText = (n: number) => round(n).toFixed(2);
  return {
    setupType: selection.selected, decision, confidence: Math.min(65, 35 + confirmations.length * 7 + Math.min(10, selection.candidates[0]?.score ? Math.floor(selection.candidates[0].score / 15) : 0)),
    strategy, entryLow: round(entryLow), entryHigh: round(entryHigh), stopLoss: round(stopLoss),
    takeProfit1: round(targets[0]), takeProfit2: round(targets[1]), takeProfit3: round(targets[2]),
    marketRegime: regime, timeframeRead: (strategy === "SCALP" ? "Scalp" : "Swing") + " multi-timeframe confirmation passed using fresh D1/H4/H1, M30/M15 and M5 readings.",
    bullishCase: decision === "BUY" ? confirmations.join(" ") : "Bullish evidence is weaker than the bearish evidence.",
    bearishCase: decision === "SELL" ? confirmations.join(" ") : "Bearish evidence is weaker than the bullish evidence.",
    rationale: "A deterministic rule-based fallback selected this direction from completed candles. Entry is a projected pullback zone, not a live executable quote.",
    confirmations, missingConfirmations: [],
    invalidation: decision === "BUY" ? `A completed-candle break below the structural stop area near ${priceText(stopLoss)} invalidates this idea.` : `A completed-candle break above the structural stop area near ${priceText(stopLoss)} invalidates this idea.`,
    nextChecks: ["Wait for price to revisit the projected entry zone.", "Require a completed-candle rejection before considering the setup."],
    risks: ["Rule-based fallback only; not independently backtested.", "Confidence is evidence quality, not probability of profit.", "No order is placed; verify spread, slippage and news risk separately."],
    source: "RULE_BASED_FALLBACK",
  };
}
