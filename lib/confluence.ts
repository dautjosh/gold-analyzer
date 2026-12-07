import type { Candle, IndicatorResult } from "./indicators";
import type { SMCAnalysis } from "./smc";
import type { FibonacciAnalysis } from "./fibonacci";

export type EvidenceDirection = "BULLISH" | "BEARISH" | "NEUTRAL";
export type EvidenceCategory = {
  name: string;
  direction: EvidenceDirection;
  detail: string;
};

export type ConfluenceAnalysis = {
  status: "READY" | "INSUFFICIENT_DATA";
  bias: EvidenceDirection;
  action: "BUY_BIAS" | "SELL_BIAS" | "WAIT";
  confirmedCategories: number;
  bullishCategories: number;
  bearishCategories: number;
  strength: "STRONG" | "MODERATE" | "WEAK" | "UNAVAILABLE";
  categories: EvidenceCategory[];
  warnings: string[];
  explanation: string;
};

type Timeframe = "M5" | "M15" | "M30" | "H1" | "H4" | "D1";
const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400,
};

function unavailable(warning: string): ConfluenceAnalysis {
  return {
    status: "INSUFFICIENT_DATA", bias: "NEUTRAL", action: "WAIT",
    confirmedCategories: 0, bullishCategories: 0, bearishCategories: 0,
    strength: "UNAVAILABLE", categories: [],
    warnings: [warning],
    explanation: "Confluence is unavailable. Wait for valid market data.",
  };
}

function fibonacciRejection(
  candles: Candle[],
  level: number,
  direction: FibonacciAnalysis["direction"],
  atr: number
): boolean {
  if (candles.length < 2 || !Number.isFinite(level) || !Number.isFinite(atr) || atr <= 0) return false;
  const tolerance = atr * 0.12;
  const confirmationDistance = atr * 0.05;
  // Inspect only the latest three completed bars. A mere touch is not a rejection:
  // price must close back through the level in the impulse direction.
  return candles.slice(-3).some(candle => {
    const touched = candle.low <= level + tolerance && candle.high >= level - tolerance;
    if (!touched) return false;
    if (direction === "BULLISH") {
      const lowerWick = Math.min(candle.open, candle.close) - candle.low;
      const body = Math.abs(candle.close - candle.open);
      return candle.close > candle.open &&
        candle.close >= level + confirmationDistance &&
        (lowerWick >= body * 1.2 || candle.close > candle.high - (candle.high - candle.low) * 0.25);
    }
    if (direction === "BEARISH") {
      const upperWick = candle.high - Math.max(candle.open, candle.close);
      const body = Math.abs(candle.close - candle.open);
      return candle.close < candle.open &&
        candle.close <= level - confirmationDistance &&
        (upperWick >= body * 1.2 || candle.close < candle.low + (candle.high - candle.low) * 0.25);
    }
    return false;
  });
}

function candleDirection(candles: Candle[]): EvidenceDirection {
  if (candles.length < 2) return "NEUTRAL";
  const previous = candles[candles.length - 2];
  const current = candles[candles.length - 1];
  const body = Math.abs(current.close - current.open);
  const range = current.high - current.low;
  if (range <= 0 || body <= 0) return "NEUTRAL";

  const bullishEngulf =
    previous.close < previous.open &&
    current.close > current.open &&
    current.open <= previous.close &&
    current.close >= previous.open;

  const bearishEngulf =
    previous.close > previous.open &&
    current.close < current.open &&
    current.open >= previous.close &&
    current.close <= previous.open;

  const lowerWick = Math.min(current.open, current.close) - current.low;
  const upperWick = current.high - Math.max(current.open, current.close);
  const closePosition = (current.close - current.low) / range;
  const bullishRejection = lowerWick >= body * 1.8 && closePosition >= 0.65;
  const bearishRejection = upperWick >= body * 1.8 && closePosition <= 0.35;

  if (bullishEngulf || bullishRejection) return "BULLISH";
  if (bearishEngulf || bearishRejection) return "BEARISH";
  return "NEUTRAL";
}

export function analyzeConfluence(input: {
  candles: Candle[];
  indicators: IndicatorResult;
  smc: SMCAnalysis;
  fibonacci: FibonacciAnalysis;
  currentTime: number;
  timeframe: Timeframe;
}): ConfluenceAnalysis {
  const { candles, indicators, smc, fibonacci, currentTime, timeframe } = input;
  if (!Array.isArray(candles) || candles.length < 200 ||
      !Number.isFinite(currentTime) || !TIMEFRAME_SECONDS[timeframe] ||
      indicators.status !== "READY" || smc.status !== "READY") {
    return unavailable("Insufficient, stale, or invalid inputs for confluence analysis.");
  }

  const latest = candles[candles.length - 1];
  const { ema20, ema50, ema200, rsi14, macd, macdSignal, macdHistogram, atr14 } = indicators;
  const required = [latest?.close, ema20, ema50, ema200, rsi14, macd, macdSignal, macdHistogram, atr14];
  if (required.some(v => typeof v !== "number" || !Number.isFinite(v)) ||
      !latest || latest.close <= 0 || (atr14 as number) <= 0) {
    return unavailable("Required indicator or price values are unavailable.");
  }

  const categories: EvidenceCategory[] = [];
  const warnings: string[] = [];
  const price = latest.close;

  // Trend is one category: EMA alignment and price vs EMA200 are not counted separately.
  let trend: EvidenceDirection = "NEUTRAL";
  if ((ema20 as number) > (ema50 as number) &&
      (ema50 as number) > (ema200 as number) && price > (ema200 as number)) trend = "BULLISH";
  else if ((ema20 as number) < (ema50 as number) &&
      (ema50 as number) < (ema200 as number) && price < (ema200 as number)) trend = "BEARISH";
  categories.push({ name: "Trend", direction: trend,
    detail: trend === "NEUTRAL" ? "Moving averages and price are not fully aligned." :
      "EMA 20/50/200 alignment and price location agree." });

  // RSI and MACD are grouped as one momentum family to avoid double counting.
  const rsi = rsi14 as number;
  const macdUp = (macd as number) > (macdSignal as number) && (macdHistogram as number) > 0;
  const macdDown = (macd as number) < (macdSignal as number) && (macdHistogram as number) < 0;
  let momentum: EvidenceDirection = "NEUTRAL";
  if (rsi >= 52 && macdUp) momentum = "BULLISH";
  else if (rsi <= 48 && macdDown) momentum = "BEARISH";
  categories.push({ name: "Momentum", direction: momentum,
    detail: momentum === "NEUTRAL" ? "RSI and MACD do not jointly confirm direction." :
      "RSI and MACD agree within one momentum category." });

  const latestEvent = smc.structure.at(-1);
  const maxAge = 6 * TIMEFRAME_SECONDS[timeframe];
  const eventAge = latestEvent ? currentTime - latestEvent.time : Infinity;
  const recentEvent = !!latestEvent && eventAge >= 0 && eventAge <= maxAge;
  const latestSweep = smc.liquiditySweeps.at(-1);
  const sweepAge = latestSweep ? currentTime - latestSweep.time : Infinity;
  const recentSweep = !!latestSweep && sweepAge >= 0 && sweepAge <= maxAge;
  let structure: EvidenceDirection = recentEvent ? latestEvent!.direction : "NEUTRAL";
  if (recentSweep && structure !== "NEUTRAL" && latestSweep!.direction !== structure) {
    warnings.push("Recent liquidity sweep conflicts with the latest structure event.");
    structure = "NEUTRAL";
  }
  categories.push({ name: "Smart Money", direction: structure,
    detail: recentEvent ? `Recent ${latestEvent!.type} structure event.` :
      recentSweep ? "Recent liquidity sweep; treated as contextual evidence." :
      "No recent time-validated structure or sweep confirmation." });

  let fibDirection: EvidenceDirection = "NEUTRAL";
  const fibReady = fibonacci.status === "READY" &&
    fibonacci.retracementStatus === "RETRACING" &&
    fibonacci.direction !== "UNKNOWN" &&
    fibonacci.nearestLevel !== null &&
    fibonacci.distanceToNearest !== null &&
    fibonacci.distanceToNearest <= (atr14 as number) * 0.25;
  const fibRejected = fibReady && fibonacciRejection(
    candles,
    fibonacci.nearestLevel!.price,
    fibonacci.direction,
    atr14 as number
  );
  if (fibRejected && fibonacci.direction !== "UNKNOWN") {
    fibDirection = fibonacci.direction;
  } else {
    warnings.push(fibReady
      ? "Fibonacci level is nearby, but no completed-candle rejection has confirmed it."
      : "Price is not sufficiently close to an active Fibonacci retracement level.");
  }
  categories.push({ name: "Fibonacci", direction: fibDirection,
    detail: fibDirection === "NEUTRAL"
      ? fibReady ? "Level proximity detected; rejection is not confirmed." : "No active Fibonacci retracement confluence."
      : `Completed-candle rejection confirmed near the ${fibonacci.nearestLevel?.label} retracement.` });

  const priceAction = candleDirection(candles);
  categories.push({ name: "Price Action", direction: priceAction,
    detail: priceAction === "NEUTRAL" ? "No qualifying engulfing or rejection candle on the latest bar." :
      "Latest candle shows a qualifying engulfing or rejection pattern." });

  const bullishCategories = categories.filter(c => c.direction === "BULLISH").length;
  const bearishCategories = categories.filter(c => c.direction === "BEARISH").length;
  const confirmedCategories = Math.max(bullishCategories, bearishCategories);
  const bias: EvidenceDirection =
    bullishCategories > bearishCategories ? "BULLISH" :
    bearishCategories > bullishCategories ? "BEARISH" : "NEUTRAL";

  const opposing = Math.min(bullishCategories, bearishCategories);
  const moderate = bias !== "NEUTRAL" && confirmedCategories >= 2 && opposing === 0;
  const decisive = moderate && confirmedCategories >= 3;
  const action = moderate ? (bias === "BULLISH" ? "BUY_BIAS" : "SELL_BIAS") : "WAIT";
  const strength = decisive ? "STRONG" : moderate ? "MODERATE" : "WEAK";

  if (opposing > 0) warnings.push("Independent evidence categories conflict; directional bias is withheld.");
  if (confirmedCategories < 2) warnings.push("At least two independent evidence categories are required.");
  if (moderate && !decisive) warnings.push("Moderate directional bias: two independent categories agree. Wait for stronger confirmation and a separately validated multi-timeframe trade plan.");

  return {
    status: "READY", bias, action, confirmedCategories,
    bullishCategories, bearishCategories, strength, categories, warnings,
    explanation: action === "WAIT"
      ? "Evidence is insufficient or conflicting. WAIT; no directional bias is issued."
      : decisive
        ? `${bias} bias has strong confirmation from at least three independent evidence categories. A separate valid trade plan is still required.`
        : `${bias} bias has moderate confirmation from two independent evidence categories. This is not an entry signal; multi-timeframe alignment and a valid trade plan are still required.`,
  };
}
