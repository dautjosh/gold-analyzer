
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

type AnalysisTimeframe = "M5" | "M15" | "M30" | "H1" | "H4" | "D1";

type AnalysisInput = {
  indicators: IndicatorResult;
  smc: SMCAnalysis;
  currentPrice: number;
  currentTime: number;
  timeframe: AnalysisTimeframe;
};

const TIMEFRAME_SECONDS: Record<AnalysisTimeframe, number> = {
  M5: 300,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14400,
  D1: 86400,
};

const MIN_ADX_FOR_TREND = 20;
const MIN_DIRECTIONAL_SCORE = 4;
const MIN_SCORE_DIFFERENCE = 3;
const MAX_STRUCTURE_AGE_CANDLES = 6;

function unavailable(): MarketIntelligence {
  return {
    status: "INSUFFICIENT_DATA",
    bias: "NEUTRAL",
    action: "WAIT",
    strength: "UNAVAILABLE",
    bullishEvidence: [],
    bearishEvidence: [],
    warnings: ["Insufficient or invalid market data."],
    explanation: "Market analysis is unavailable. Wait for valid data.",
  };
}

export function analyzeMarket(
  input: AnalysisInput
): MarketIntelligence {
  const { indicators, smc, currentPrice, currentTime, timeframe } = input;

  if (
    !Number.isFinite(currentPrice) ||
    currentPrice <= 0 ||
    !Number.isFinite(currentTime) ||
    !TIMEFRAME_SECONDS[timeframe] ||
    indicators.status !== "READY" ||
    smc.status !== "READY"
  ) {
    return unavailable();
  }

  const values = [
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
    values.some(
      (value) =>
        value === null ||
        !Number.isFinite(value)
    )
  ) {
    return unavailable();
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
    adx14 === null ||
    rsi14 < 0 ||
    rsi14 > 100 ||
    atr14 <= 0 ||
    adx14 < 0
  ) {
    return unavailable();
  }

  const bullish: string[] = [];
  const bearish: string[] = [];
  const warnings: string[] = [];

  let bullishPoints = 0;
  let bearishPoints = 0;

  // 1. Moving-average alignment.
  if (ema20 > ema50 && ema50 > ema200) {
    bullishPoints += 2;
    bullish.push("EMA 20 > EMA 50 > EMA 200: bullish alignment.");
  } else if (ema20 < ema50 && ema50 < ema200) {
    bearishPoints += 2;
    bearish.push("EMA 20 < EMA 50 < EMA 200: bearish alignment.");
  } else {
    warnings.push("Moving averages are not fully aligned.");
  }

  // 2. Price relative to the long-term average.
  if (currentPrice > ema200) {
    bullishPoints++;
    bullish.push("Price is above EMA 200.");
  } else if (currentPrice < ema200) {
    bearishPoints++;
    bearish.push("Price is below EMA 200.");
  } else {
    warnings.push("Price is at EMA 200.");
  }

  // 3. RSI momentum.
  if (rsi14 >= 55 && rsi14 < 70) {
    bullishPoints++;
    bullish.push("RSI indicates positive momentum.");
  } else if (rsi14 > 30 && rsi14 <= 45) {
    bearishPoints++;
    bearish.push("RSI indicates negative momentum.");
  } else if (rsi14 >= 70) {
    warnings.push("RSI is overbought; bullish momentum may be extended.");
  } else if (rsi14 <= 30) {
    warnings.push("RSI is oversold; bearish momentum may be extended.");
  } else {
    warnings.push("RSI is in a neutral momentum range.");
  }

  // 4. MACD line, signal line and histogram must agree.
  const macdBullish =
    macd > macdSignal && macdHistogram > 0;

  const macdBearish =
    macd < macdSignal && macdHistogram < 0;

  if (macdBullish) {
    bullishPoints++;
    bullish.push("MACD is above its signal line with a positive histogram.");
  } else if (macdBearish) {
    bearishPoints++;
    bearish.push("MACD is below its signal line with a negative histogram.");
  } else {
    warnings.push("MACD line and histogram do not provide aligned momentum.");
  }

  // 5. ADX measures trend strength, not direction.
  const trendStrong = adx14 >= MIN_ADX_FOR_TREND;

  if (trendStrong) {
    warnings.push(
      `ADX is ${adx14.toFixed(2)}: trend strength meets the configured threshold.`
    );
  } else {
    warnings.push(
      `ADX is ${adx14.toFixed(2)}: trend strength is below ${MIN_ADX_FOR_TREND}.`
    );
  }

  // 6. Volatility context.
  warnings.push(
    `ATR is ${atr14.toFixed(2)}: account for current market volatility when evaluating risk.`
  );

  // 7. Market structure must be recent.
  const latestStructure = smc.structure.at(-1);

  let structureConfirmed = false;

  if (
    latestStructure &&
    Number.isFinite(currentTime)
  ) {
    const age = currentTime - latestStructure.time;
    const maximumAge = MAX_STRUCTURE_AGE_CANDLES * TIMEFRAME_SECONDS[timeframe];

    if (
      age >= 0 &&
      age <= maximumAge &&
      latestStructure.direction === "BULLISH"
    ) {
      bullishPoints += 2;
      bullish.push(
        `Recent bullish ${latestStructure.type} confirms bullish structure.`
      );
      structureConfirmed = true;
    } else if (
      age >= 0 &&
      age <= maximumAge &&
      latestStructure.direction === "BEARISH"
    ) {
      bearishPoints += 2;
      bearish.push(
        `Recent bearish ${latestStructure.type} confirms bearish structure.`
      );
      structureConfirmed = true;
    } else {
      warnings.push("Latest market structure event is old or not time-validated.");
    }
  } else {
    warnings.push("Current candle time is unavailable; structure recency cannot be verified.");
  }

  if (!structureConfirmed) {
    warnings.push("No recent time-validated structure confirmation is available.");
  }

  // 8. Liquidity sweeps are contextual, not directional points.
  const latestSweep = smc.liquiditySweeps.at(-1);

  if (latestSweep) {
    warnings.push(
      `${latestSweep.direction} liquidity sweep detected. A sweep alone does not confirm reversal.`
    );
  } else {
    warnings.push("No liquidity sweep pattern was detected.");
  }

  // 9. Directional score.
  const difference = Math.abs(bullishPoints - bearishPoints);

  let bias: MarketBias = "NEUTRAL";

  if (bullishPoints > bearishPoints) {
    bias = "BULLISH";
  } else if (bearishPoints > bullishPoints) {
    bias = "BEARISH";
  }

  const dominantScore = Math.max(bullishPoints, bearishPoints);
  const opposingScore = Math.min(bullishPoints, bearishPoints);

  const significantConflict =
    opposingScore >= 3 &&
    difference < 3;

  // 10. Evidence strength is a rule-based grade, not probability.
  const strength =
    difference >= 5 && dominantScore >= 6
      ? "STRONG"
      : difference >= 3 && dominantScore >= 4
        ? "MODERATE"
        : "WEAK";

  // 11. Confirmation requirements.
  const directionHasMomentum =
    bias === "BULLISH"
      ? macdBullish && rsi14 >= 50
      : bias === "BEARISH"
        ? macdBearish && rsi14 <= 50
        : false;

  const action =
    bias === "NEUTRAL" ||
    dominantScore < MIN_DIRECTIONAL_SCORE ||
    difference < MIN_SCORE_DIFFERENCE ||
    significantConflict ||
    !trendStrong ||
    !structureConfirmed ||
    !directionHasMomentum
      ? "WAIT"
      : bias === "BULLISH"
        ? "BUY_BIAS"
        : "SELL_BIAS";

  if (significantConflict) {
    warnings.push("Material opposing evidence prevents a directional assessment.");
  }

  if (!trendStrong) {
    warnings.push("Directional assessment withheld because ADX is below threshold.");
  }

  if (!directionHasMomentum) {
    warnings.push("Momentum confirmation is insufficient.");
  }

  const explanation =
    action === "WAIT"
      ? "The available evidence does not meet all directional confirmation requirements. Wait for clearer market conditions."
      : action === "BUY_BIAS"
        ? "The available evidence supports a bullish directional bias. This is not a confirmed entry or an instruction to execute a trade."
        : "The available evidence supports a bearish directional bias. This is not a confirmed entry or an instruction to execute a trade.";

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
