import type { Candle, IndicatorResult } from "./indicators";
import type { SMCAnalysis } from "./smc";
import type { FibonacciAnalysis } from "./fibonacci";
import type { ConfluenceAnalysis } from "./confluence";
import type { MultiTimeframeAnalysis } from "./multi-timeframe";

export type TradePlanStatus =
  | "ENTRY_ZONE_ACTIVE"
  | "WAITING_FOR_ENTRY"
  | "NO_VALID_SETUP";

export type PriceZone = { low: number; high: number; source: string };

export type TradePlan = {
  status: TradePlanStatus;
  direction: "LONG" | "SHORT" | "NONE";
  entryZone: PriceZone | null;
  currentPrice: number | null;
  distanceToEntry: number | null;
  stopLoss: number | null;
  stopReason: string;
  targets: Array<{ label: "TP1" | "TP2" | "TP3"; price: number; rewardRisk: number }>;
  riskReward: number | null;
  invalidation: string;
  expiryBars: number;
  reason: string;
};

const EMPTY: TradePlan = {
  status: "NO_VALID_SETUP", direction: "NONE", entryZone: null,
  currentPrice: null, distanceToEntry: null, stopLoss: null,
  stopReason: "No validated structural invalidation level.",
  targets: [], riskReward: null,
  invalidation: "No active trade plan.", expiryBars: 0,
  reason: "A qualified directional bias and valid entry structure are required.",
};

function validZone(low: number, high: number): boolean {
  return Number.isFinite(low) && Number.isFinite(high) &&
    low > 0 && high >= low;
}

export function buildTradePlan(input: {
  candles: Candle[];
  indicators: IndicatorResult;
  smc: SMCAnalysis;
  fibonacci: FibonacciAnalysis;
  confluence: ConfluenceAnalysis;
  multiTimeframe?: MultiTimeframeAnalysis | null;
}): TradePlan {
  const { candles, indicators, smc, fibonacci, confluence, multiTimeframe } = input;
  const matchingMtfDecision = confluence.action === "BUY_BIAS" ? "BUY_BIAS" :
    confluence.action === "SELL_BIAS" ? "SELL_BIAS" : "WAIT";
  const mtfAge = multiTimeframe ? Date.now() - multiTimeframe.generatedAt : Infinity;
  const mtfFresh = Number.isFinite(mtfAge) && mtfAge >= 0 && mtfAge <= 120_000;
  const mtfQualified = mtfFresh && multiTimeframe?.status === "READY" &&
    multiTimeframe.phase === "ALIGNED" && multiTimeframe.triggerConfirmed &&
    multiTimeframe.decision === matchingMtfDecision && matchingMtfDecision !== "WAIT";
  if (!mtfQualified) {
    return { ...EMPTY, reason: !multiTimeframe
      ? "Six-timeframe research has not been run. WAIT; no trade plan is generated."
      : !mtfFresh
        ? "Six-timeframe research is missing or older than two minutes. Run a fresh scan; no trade plan is generated."
        : "Six-timeframe research is incomplete, conflicting, lacks an M5 trigger, or disagrees with the selected timeframe. WAIT; no trade plan is generated." };
  }
  if (!Array.isArray(candles) || candles.length < 200 ||
      indicators.status !== "READY" || smc.status !== "READY" ||
      confluence.status !== "READY" ||
      (confluence.action !== "BUY_BIAS" && confluence.action !== "SELL_BIAS")) {
    return { ...EMPTY, reason: "No qualified directional bias. WAIT; no trade plan is generated." };
  }

  const latest = candles[candles.length - 1];
  const atr = indicators.atr14;
  if (!latest || !Number.isFinite(latest.close) || latest.close <= 0 ||
      typeof atr !== "number" || !Number.isFinite(atr) || atr <= 0) {
    return { ...EMPTY, reason: "Current price or ATR is unavailable; trade planning is suspended." };
  }

  const bullish = confluence.action === "BUY_BIAS";
  const direction = bullish ? "LONG" : "SHORT";
  const price = latest.close;
  const tolerance = atr * 0.18;
  const maxDistance = atr * 1.5;

  const candidates: PriceZone[] = [];
  for (const block of smc.orderBlocks) {
    if (block.mitigated || (bullish ? block.direction !== "BULLISH" : block.direction !== "BEARISH")) continue;
    if (validZone(block.low, block.high)) candidates.push({ low: block.low, high: block.high, source: "Unmitigated order block" });
  }
  for (const gap of smc.fairValueGaps) {
    if (gap.mitigated || (bullish ? gap.direction !== "BULLISH" : gap.direction !== "BEARISH")) continue;
    if (validZone(gap.bottom, gap.top)) candidates.push({ low: gap.bottom, high: gap.top, source: "Unmitigated fair value gap" });
  }
  if (fibonacci.status === "READY" && fibonacci.retracementStatus === "RETRACING" &&
      fibonacci.direction === confluence.bias && fibonacci.nearestLevel &&
      Number.isFinite(fibonacci.nearestLevel.price)) {
    const level = fibonacci.nearestLevel.price;
    candidates.push({ low: level - tolerance, high: level + tolerance, source: `Fibonacci ${fibonacci.nearestLevel.label} retracement zone` });
  }

  // Only zones that can still be approached without chasing price are eligible.
  const eligible = candidates.filter(zone => {
    const center = (zone.low + zone.high) / 2;
    const distance = Math.abs(price - center);
    return distance <= maxDistance && (bullish ? center <= price + tolerance : center >= price - tolerance);
  }).sort((a, b) =>
    Math.abs(price - (a.low + a.high) / 2) -
    Math.abs(price - (b.low + b.high) / 2)
  );

  const zone = eligible[0];
  if (!zone) {
    return { ...EMPTY, direction, currentPrice: price,
      reason: "No nearby, unmitigated entry zone agrees with the qualified bias. Do not chase price." };
  }

  const entry = (zone.low + zone.high) / 2;
  const distanceToEntry = Math.abs(price - entry);
  const buffer = atr * 0.2;

  const structuralInvalidations = bullish
    ? smc.swingLows.filter(level => Number.isFinite(level) && level < zone.low)
    : smc.swingHighs.filter(level => Number.isFinite(level) && level > zone.high);
  const invalidationSwing = bullish
    ? structuralInvalidations.sort((a, b) => b - a)[0]
    : structuralInvalidations.sort((a, b) => a - b)[0];

  const stopLoss = bullish
    ? Math.min(zone.low, invalidationSwing ?? zone.low) - buffer
    : Math.max(zone.high, invalidationSwing ?? zone.high) + buffer;

  const risk = bullish ? entry - stopLoss : stopLoss - entry;
  if (!Number.isFinite(risk) || risk <= 0) {
    return { ...EMPTY, direction, currentPrice: price,
      reason: "A valid structural stop-loss could not be calculated." };
  }

  // A target must still be ahead of both the proposed entry and current price.
  // Historical swing levels already crossed by price cannot be presented as future targets.
  const targetLevels = (bullish ? smc.swingHighs : smc.swingLows)
    .filter(level =>
      Number.isFinite(level) &&
      (bullish ? level > entry && level > price : level < entry && level < price)
    )
    .sort((a, b) => bullish ? a - b : b - a);
  const uniqueTargets = targetLevels.filter((level, index) =>
    index === 0 || Math.abs(level - targetLevels[index - 1]) > atr * 0.15
  );

  const targets = uniqueTargets.slice(0, 3).map((target, index) => ({
    label: (["TP1", "TP2", "TP3"] as const)[index],
    price: target,
    rewardRisk: Math.abs(target - entry) / risk,
  }));

  if (targets.length === 0 || targets[0].rewardRisk < 1.5) {
    return { ...EMPTY, direction, currentPrice: price,
      reason: "Available structural liquidity targets do not provide at least 1:1.5 reward-to-risk." };
  }

  const insideZone = price >= zone.low && price <= zone.high;
  const status: TradePlanStatus = insideZone ? "ENTRY_ZONE_ACTIVE" : "WAITING_FOR_ENTRY";

  return {
    status,
    direction,
    entryZone: zone,
    currentPrice: price,
    distanceToEntry,
    stopLoss,
    stopReason: invalidationSwing === undefined
      ? "Beyond the entry zone with an ATR volatility buffer; no qualifying swing beyond the zone was found."
      : `Beyond the latest qualifying structural swing (${invalidationSwing}) with an ATR volatility buffer.`,
    targets,
    riskReward: targets[0].rewardRisk,
    invalidation: bullish
      ? `A move below ${stopLoss.toFixed(2)} invalidates this long idea.`
      : `A move above ${stopLoss.toFixed(2)} invalidates this short idea.`,
    expiryBars: 12,
    reason: insideZone
      ? "Price is currently inside the proposed research entry zone. Wait for a completed-candle trigger; this is not an order."
      : "Qualified bias and structural zone found, but price has not returned to the entry zone. Wait; do not chase.",
  };
}
