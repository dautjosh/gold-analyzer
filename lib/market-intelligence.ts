
import type { IndicatorResult } from "./indicators";
import type { SMCAnalysis } from "./smc";

export type MarketBias = "BULLISH" | "BEARISH" | "NEUTRAL";

export type MarketIntelligence = {
  status: "READY" | "INSUFFICIENT_DATA";
  bias: MarketBias;
  action: "BUY_BIAS" | "SELL_BIAS" | "WAIT";
  strength: "STRONG" | "MODERATE" | "WEAK" | "UNAVAILABLE";
  bullishEvidence: string[];
  bearishEvidence: string[];
  warnings: string[];
  explanation: string;
};

type AnalysisInput = {
  indicators: IndicatorResult;
  smc: SMCAnalysis;
  currentPrice: number;
};

const MIN_ADX_FOR_TREND = 20;

export function analyzeMarket(
  input: AnalysisInput
): MarketIntelligence {
  const empty: MarketIntelligence = {
    status: "INSUFFICIENT_DATA",
    bias: "NEUTRAL",
    action: "WAIT",
    strength: "UNAVAILABLE",
    bullishEvidence: [],
    bearishEvidence: [],
    warnings: ["Insufficient or invalid market data."],
    explanation: "Market analysis is unavailable. Wait for valid data.",
  };

  const { indicators, smc, currentPrice } = input;

  if (
    !Number.isFinite(currentPrice) ||
    currentPrice <= 0 ||
    indicators.status !== "READY" ||
    smc.status !== "READY"
  ) {
    return empty;
  }

  const required = [
    indicators.ema20,
    indicators.ema50,
    indicators.ema200,
    indicators.rsi14,
    indicators.macd,
    indicators.macdSignal,
    indicators.macdHistogram,
    indicators.atr14,
    indicators.adx14,
  ];

  if (
    required.some(
      (value) =>
        value === null ||
        !Number.isFinite(value)
    )
  ) {
    return empty;
  }

  const bullish: string[] = [];
  const bearish: string[] = [];
  const warnings: string[] = [];

  let bullishPoints = 0;
  let bearishPoints = 0;

  const {
    ema20,
    ema50,
    ema200,
    rsi14,
    macd,
    macdSignal,
    macdHistogram,
    atr14,
    adx14,
  } = indicators;

  if (
    ema20 === null ||
    ema50 === null ||
    ema200 === null ||
    rsi14 === null ||
    macd === null ||
    macdSignal === null ||
    macdHistogram === null ||
    atr14 === null ||
    adx14 === null
  ) {
    return empty;
  }

  // EMA trend alignment
  if (ema20 > ema50 && ema50 > ema200) {
    bullishPoints += 2;
    bullish.push("EMA 20 > EMA 50 > EMA 200: bullish alignment.");
  } else if (ema20 < ema50 && ema50 < ema200) {
    bearishPoints += 2;
    bearish.push("EMA 20 < EMA 50 < EMA 200: bearish alignment.");
  } else {
    warnings.push("Moving averages are not fully aligned.");
  }

  // Price relative to long-term average
  if (currentPrice > ema200) {
    bullishPoints++;
    bullish.push("Price is above EMA 200.");
  } else if (currentPrice < ema200) {
    bearishPoints++;
    bearish.push("Price is below EMA 200.");
  }

  // RSI interpretation
  if (rsi14 >= 55 && rsi14 < 70) {
    bullishPoints++;
    bullish.push("RSI shows positive momentum.");
  } else if (rsi14 <= 45 && rsi14 > 30) {
    bearishPoints++;
    bearish.push("RSI shows negative momentum.");
  } else if (rsi14 >= 70) {
    warnings.push("RSI is overbought; bullish continuation may be extended.");
  } else if (rsi14 <= 30) {
    warnings.push("RSI is oversold; bearish continuation may be extended.");
  } else {
    warnings.push("RSI is in a neutral momentum range.");
  }

  // MACD
  if (macdHistogram > 0 && macd > macdSignal) {
    bullishPoints++;
    bullish.push("MACD histogram is positive.");
  } else if (macdHistogram < 0 && macd < macdSignal) {
    bearishPoints++;
    bearish.push("MACD histogram is negative.");
  } else {
    warnings.push("MACD momentum is mixed.");
  }

  // Trend strength
  if (adx14 < MIN_ADX_FOR_TREND) {
    warnings.push("ADX indicates a potentially weak or ranging trend.");
  } else {
    bullish.push(
      `ADX is ${adx14.toFixed(2)}: directional trend strength is elevated.`
    );
  }

  // ATR
  if (atr14 <= 0) {
    warnings.push("ATR is invalid; volatility cannot be assessed.");
    return empty;
  }

  // Smart Money structure
  const latestStructure = smc.structure.at(-1);

  if (latestStructure?.direction === "BULLISH") {
    bullishPoints += 2;
    bullish.push(
      `Latest market structure event is bullish ${latestStructure.type}.`
    );
  } else if (latestStructure?.direction === "BEARISH") {
    bearishPoints += 2;
    bearish.push(
      `Latest market structure event is bearish ${latestStructure.type}.`
    );
  } else {
    warnings.push("No confirmed recent BOS or CHoCH was detected.");
  }

  // Recent liquidity sweep
  const latestSweep = smc.liquiditySweeps.at(-1);

  if (latestSweep?.direction === "BULLISH") {
    bullish.push("A bullish liquidity sweep was detected.");
    bullishPoints++;
  } else if (latestSweep?.direction === "BEARISH") {
    bearish.push("A bearish liquidity sweep was detected.");
    bearishPoints++;
  }

  // Determine directional bias
  let bias: MarketBias = "NEUTRAL";

  if (bullishPoints > bearishPoints) {
    bias = "BULLISH";
  } else if (bearishPoints > bullishPoints) {
    bias = "BEARISH";
  }

  const difference = Math.abs(bullishPoints - bearishPoints);

  const conflicting =
    bullishPoints > 0 &&
    bearishPoints > 0;

  if (conflicting) {
    warnings.push(
      "Bullish and bearish evidence are both present. Directional agreement is incomplete."
    );
  }

  if (adx14 < MIN_ADX_FOR_TREND) {
    warnings.push(
      "Trend strength is below the configured threshold. Avoid treating directional bias as a confirmed trend."
    );
  }

  const strength =
    difference >= 5
      ? "STRONG"
      : difference >= 3
        ? "MODERATE"
        : "WEAK";

  // Bias is not an entry instruction.
  const action =
    bias === "NEUTRAL" ||
    difference < 3 ||
    conflicting ||
    adx14 < MIN_ADX_FOR_TREND
      ? "WAIT"
      : bias === "BULLISH"
        ? "BUY_BIAS"
        : "SELL_BIAS";

  const explanation =
    action === "WAIT"
      ? "The available evidence does not justify a directional trading bias. Wait for clearer confirmation."
      : action === "BUY_BIAS"
        ? "The calculated evidence leans bullish. This is a directional bias, not a confirmed entry or guaranteed trade."
        : "The calculated evidence leans bearish. This is a directional bias, not a confirmed entry or guaranteed trade.";

  return {
    status: "READY",
    bias,
    action,
    strength,
    bullishEvidence: bullish,
    bearishEvidence: bearish,
    warnings,
    explanation,
  };
}
