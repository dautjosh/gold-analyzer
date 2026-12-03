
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

  if (
    rsi14 < 0 ||
    rsi14 > 100 ||
    atr14 <= 0 ||
    adx14 < 0
  ) {
    return empty;
  }

  const bullish: string[] = [];
  const bearish: string[] = [];
  const warnings: string[] = [];

  let bullishPoints = 0;
  let bearishPoints = 0;

  // 1. EMA trend alignment
  if (ema20 > ema50 && ema50 > ema200) {
    bullishPoints += 2;
    bullish.push(
      "EMA 20 > EMA 50 > EMA 200: bullish alignment."
    );
  } else if (ema20 < ema50 && ema50 < ema200) {
    bearishPoints += 2;
    bearish.push(
      "EMA 20 < EMA 50 < EMA 200: bearish alignment."
    );
  } else {
    warnings.push(
      "Moving averages are not fully aligned."
    );
  }

  // 2. Price relative to EMA 200
  if (currentPrice > ema200) {
    bullishPoints++;
    bullish.push("Price is above EMA 200.");
  } else if (currentPrice < ema200) {
    bearishPoints++;
    bearish.push("Price is below EMA 200.");
  } else {
    warnings.push(
      "Price is at EMA 200; long-term direction is unclear."
    );
  }

  // 3. RSI momentum
  if (rsi14 >= 55 && rsi14 < 70) {
    bullishPoints++;
    bullish.push("RSI indicates positive momentum.");
  } else if (rsi14 > 30 && rsi14 <= 45) {
    bearishPoints++;
    bearish.push("RSI indicates negative momentum.");
  } else if (rsi14 >= 70) {
    warnings.push(
      "RSI is overbought; bullish continuation may be extended."
    );
  } else if (rsi14 <= 30) {
    warnings.push(
      "RSI is oversold; bearish continuation may be extended."
    );
  } else {
    warnings.push(
      "RSI is in a neutral momentum range."
    );
  }

  // 4. MACD momentum
  if (macdHistogram > 0) {
    bullishPoints++;
    bullish.push(
      "MACD histogram is positive: bullish momentum."
    );
  } else if (macdHistogram < 0) {
    bearishPoints++;
    bearish.push(
      "MACD histogram is negative: bearish momentum."
    );
  } else {
    warnings.push(
      "MACD histogram is neutral."
    );
  }

  // 5. ADX: trend strength ONLY, never direction
  if (adx14 >= MIN_ADX_FOR_TREND) {
    warnings.push(
      `ADX is ${adx14.toFixed(2)}: trend strength is elevated. ADX does not identify bullish or bearish direction.`
    );
  } else {
    warnings.push(
      `ADX is ${adx14.toFixed(2)}: trend strength is below the configured threshold.`
    );
  }

  // 6. Volatility context
  warnings.push(
    `ATR is ${atr14.toFixed(2)}: use current volatility when evaluating risk and stop distance.`
  );

  // 7. Latest confirmed market structure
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
    warnings.push(
      "No confirmed recent BOS or CHoCH was detected."
    );
  }

  // 8. Latest detected liquidity sweep
  const latestSweep = smc.liquiditySweeps.at(-1);

  if (latestSweep?.direction === "BULLISH") {
    bullishPoints++;
    bullish.push(
      "A bullish liquidity sweep pattern was detected. Reversal confirmation is still required."
    );
  } else if (latestSweep?.direction === "BEARISH") {
    bearishPoints++;
    bearish.push(
      "A bearish liquidity sweep pattern was detected. Reversal confirmation is still required."
    );
  } else {
    warnings.push(
      "No recent liquidity sweep pattern was detected."
    );
  }

  // 9. Determine directional balance
  let bias: MarketBias = "NEUTRAL";

  if (bullishPoints > bearishPoints) {
    bias = "BULLISH";
  } else if (bearishPoints > bullishPoints) {
    bias = "BEARISH";
  }

  const difference = Math.abs(
    bullishPoints - bearishPoints
  );

  const conflicting =
    bullishPoints > 0 && bearishPoints > 0;

  if (conflicting) {
    warnings.push(
      "Bullish and bearish evidence are both present. Directional agreement is incomplete."
    );
  }

  if (bias === "NEUTRAL") {
    warnings.push(
      "Bullish and bearish evidence are balanced. No directional bias is established."
    );
  }

  // 10. Evidence strength
  const strength =
    difference >= 5
      ? "STRONG"
      : difference >= 3
        ? "MODERATE"
        : "WEAK";

  // 11. Final assessment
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
        ? "The calculated evidence leans bullish. This is a directional assessment, not a confirmed entry or guaranteed trade."
        : "The calculated evidence leans bearish. This is a directional assessment, not a confirmed entry or guaranteed trade.";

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
