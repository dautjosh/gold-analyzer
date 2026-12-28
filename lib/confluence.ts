import type { Candle, IndicatorResult } from "./indicators";
import type { SMCAnalysis } from "./smc";
import type { FibonacciAnalysis } from "./fibonacci";

export type EvidenceDirection = "BULLISH" | "BEARISH" | "NEUTRAL";
export type EvidenceCategory = { name: string; direction: EvidenceDirection; detail: string };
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
type Timeframe = "W1" | "M5" | "M15" | "M30" | "H1" | "H4" | "D1";
const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  W1: 604800, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400,
};

function unavailable(reason: string): ConfluenceAnalysis {
  return { status:"INSUFFICIENT_DATA", bias:"NEUTRAL", action:"WAIT", confirmedCategories:0,
    bullishCategories:0, bearishCategories:0, strength:"UNAVAILABLE", categories:[],
    warnings:[reason], explanation:"Price-action analysis is unavailable; wait for valid completed candles." };
}
function candleSignal(candles: Candle[]): EvidenceDirection {
  if (candles.length < 2) return "NEUTRAL";
  const p = candles[candles.length - 2], c = candles[candles.length - 1];
  const range = c.high - c.low, body = Math.abs(c.close - c.open);
  if (range <= 0) return "NEUTRAL";
  const closePos = (c.close - c.low) / range;
  const lower = Math.min(c.open,c.close) - c.low;
  const upper = c.high - Math.max(c.open,c.close);
  const bullEngulf = p.close < p.open && c.close > c.open && c.open <= p.close && c.close >= p.open;
  const bearEngulf = p.close > p.open && c.close < c.open && c.open >= p.close && c.close <= p.open;
  if (bullEngulf || (lower >= Math.max(body, range * 0.12) * 1.5 && closePos >= 0.65)) return "BULLISH";
  if (bearEngulf || (upper >= Math.max(body, range * 0.12) * 1.5 && closePos <= 0.35)) return "BEARISH";
  return "NEUTRAL";
}
function fibSignal(candles: Candle[], fib: FibonacciAnalysis, atr: number): EvidenceDirection {
  if (fib.status !== "READY" || fib.retracementStatus !== "RETRACING" ||
      fib.direction === "UNKNOWN" || !fib.nearestLevel ||
      !Number.isFinite(fib.nearestLevel.price) || fib.distanceToNearest === null ||
      fib.distanceToNearest > atr * 0.4) return "NEUTRAL";
  const level = fib.nearestLevel.price;
  const recent = candles.slice(-3);
  const touched = recent.some(c => c.low <= level + atr * 0.18 && c.high >= level - atr * 0.18);
  if (!touched) return "NEUTRAL";
  const last = candles[candles.length - 1];
  if (fib.direction === "BULLISH" && last.close > last.open && last.close >= level - atr * 0.05) return "BULLISH";
  if (fib.direction === "BEARISH" && last.close < last.open && last.close <= level + atr * 0.05) return "BEARISH";
  return "NEUTRAL";
}
export function analyzeConfluence(input: {
  candles: Candle[]; indicators: IndicatorResult; smc: SMCAnalysis; fibonacci: FibonacciAnalysis;
  currentTime: number; timeframe: Timeframe;
}): ConfluenceAnalysis {
  const { candles, indicators, smc, fibonacci, currentTime, timeframe } = input;
  if (!Array.isArray(candles) || candles.length < 50 || !Number.isFinite(currentTime) ||
      !TIMEFRAME_SECONDS[timeframe] || indicators.status !== "READY" || smc.status !== "READY") {
    return unavailable("At least 50 valid completed candles, ATR and structure data are required.");
  }
  const latest = candles[candles.length - 1], atr = indicators.atr14;
  if (!latest || !Number.isFinite(latest.close) || latest.close <= 0 ||
      typeof atr !== "number" || !Number.isFinite(atr) || atr <= 0) return unavailable("Price or ATR is unavailable.");

  const categories: EvidenceCategory[] = [], warnings: string[] = [];
  const maxAge = TIMEFRAME_SECONDS[timeframe] * 12;
  const event = smc.structure.at(-1);
  const eventAge = event ? currentTime - event.time : Infinity;
  const recentEvent = !!event && eventAge >= 0 && eventAge <= maxAge;
  const structure: EvidenceDirection = recentEvent ? event!.direction : "NEUTRAL";
  categories.push({ name:"Market Structure", direction:structure,
    detail:recentEvent ? `${event!.type} ${event!.direction.toLowerCase()} break at ${event!.price}.` : `Swing trend: ${smc.trend.toLowerCase()}; no recent confirmed break.` });

  const sweep = smc.liquiditySweeps.at(-1);
  const sweepAge = sweep ? currentTime - sweep.time : Infinity;
  const recentSweep = !!sweep && sweepAge >= 0 && sweepAge <= maxAge;
  categories.push({ name:"Liquidity", direction:recentSweep ? sweep!.direction : "NEUTRAL",
    detail:recentSweep ? `${sweep!.direction} liquidity sweep around ${sweep!.level}.` : "No recent confirmed liquidity sweep; this is context, not a required signal." });

  const activeZones = [
    ...smc.orderBlocks.filter(z => !z.mitigated).map(z => ({direction:z.direction, low:z.low, high:z.high, label:"order block"})),
    ...smc.fairValueGaps.filter(z => !z.mitigated).map(z => ({direction:z.direction, low:z.bottom, high:z.top, label:"fair value gap"}))
  ].filter(z => Number.isFinite(z.low) && Number.isFinite(z.high) && z.high >= z.low);
  const touching = activeZones.filter(z => latest.close >= z.low - atr * 0.25 && latest.close <= z.high + atr * 0.25);
  const zoneDirections = new Set(touching.map(z => z.direction));
  const zoneDirection: EvidenceDirection = zoneDirections.size === 1 ? [...zoneDirections][0] : "NEUTRAL";
  categories.push({name:"Supply & Demand", direction:zoneDirection,
    detail:touching.length ? `Price is interacting with ${touching.map(z=>z.label).join(" / ")} zone(s).` : "No active supply/demand zone is close to current price."});

  const fibDirection = fibSignal(candles, fibonacci, atr);
  categories.push({name:"Fibonacci", direction:fibDirection,
    detail:fibDirection === "NEUTRAL" ? "No nearby retracement reaction is confirmed." : `Price reaction supports the ${fibDirection.toLowerCase()} Fibonacci retracement.`});

  const candle = candleSignal(candles);
  categories.push({name:"Candle Confirmation", direction:candle,
    detail:candle === "NEUTRAL" ? "Latest completed candle has no clear rejection or engulfing confirmation." : `Latest completed candle supports ${candle.toLowerCase()} continuation/rejection.`});

  const bullishCategories = categories.filter(c=>c.direction==="BULLISH").length;
  const bearishCategories = categories.filter(c=>c.direction==="BEARISH").length;
  const confirmedCategories = Math.max(bullishCategories,bearishCategories);
  const bias: EvidenceDirection = bullishCategories > bearishCategories ? "BULLISH" :
    bearishCategories > bullishCategories ? "BEARISH" : "NEUTRAL";
  const opposing = Math.min(bullishCategories,bearishCategories);
  const structuralSupport = categories.slice(0,3).some(c=>c.direction===bias);
  const qualified = bias !== "NEUTRAL" && opposing === 0 && confirmedCategories >= 2 && structuralSupport;
  const strong = qualified && confirmedCategories >= 3;
  const action = qualified ? (bias === "BULLISH" ? "BUY_BIAS" : "SELL_BIAS") : "WAIT";
  if (opposing > 0) warnings.push("Price-action evidence is mixed; reduce conviction and wait for clearer structure.");
  if (confirmedCategories < 2) warnings.push("Only one or no independent price-action confirmations are present.");
  if (qualified && !strong) warnings.push("Moderate setup: look for a clean entry trigger and manage risk carefully.");
  return {status:"READY",bias,action,confirmedCategories,bullishCategories,bearishCategories,
    strength:strong?"STRONG":qualified?"MODERATE":"WEAK",categories,warnings,
    explanation:action==="WAIT"?"No clear price-action direction yet. WAIT for structure, liquidity or zone reaction to develop.":
      `${bias} price-action bias from ${confirmedCategories} independent confirmations. This is a research bias, not an automatic entry.`};
}
