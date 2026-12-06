import type { Candle } from "./indicators";

export type FibonacciLevel = {
  ratio: number;
  price: number;
  label: string;
};

export type FibonacciAnalysis = {
  status: "READY" | "INSUFFICIENT_DATA";
  direction: "BULLISH" | "BEARISH" | "UNKNOWN";
  retracementStatus: "IMPULSE_ACTIVE" | "RETRACING" | "EXTENDED" | "INVALIDATED" | "UNAVAILABLE";
  retracementDepth: number | null;
  swingLow: number | null;
  swingHigh: number | null;
  currentPrice: number | null;
  levels: FibonacciLevel[];
  nearestLevel: FibonacciLevel | null;
  distanceToNearest: number | null;
  message: string;
};

type Pivot = { index: number; price: number; kind: "HIGH" | "LOW" };

const PIVOT_RADIUS = 3;
const LOOKBACK_CANDLES = 120;
const MIN_IMPULSE_ATR = 1.5;
const ATR_PERIOD = 14;
const RETRACEMENTS = [
  { ratio: 0.382, label: "38.2%" },
  { ratio: 0.5, label: "50.0%" },
  { ratio: 0.618, label: "61.8%" },
  { ratio: 0.786, label: "78.6%" },
];

function validCandle(c: Candle): boolean {
  return Number.isFinite(c.time) &&
    Number.isFinite(c.open) &&
    Number.isFinite(c.high) &&
    Number.isFinite(c.low) &&
    Number.isFinite(c.close) &&
    c.low > 0 &&
    c.high >= c.low &&
    c.open >= c.low && c.open <= c.high &&
    c.close >= c.low && c.close <= c.high;
}

function findPivots(candles: Candle[]): Pivot[] {
  const pivots: Pivot[] = [];
  for (let i = PIVOT_RADIUS; i < candles.length - PIVOT_RADIUS; i++) {
    const c = candles[i];
    const left = candles.slice(i - PIVOT_RADIUS, i);
    const right = candles.slice(i + 1, i + PIVOT_RADIUS + 1);
    const isHigh =
      left.every((x) => c.high > x.high) &&
      right.every((x) => c.high >= x.high);
    const isLow =
      left.every((x) => c.low < x.low) &&
      right.every((x) => c.low <= x.low);
    // An outside candle can qualify as both a high and low; do not treat
    // two prices from the same candle as a chronological swing impulse.
    if (isHigh !== isLow) {
      if (isHigh) pivots.push({ index: i, price: c.high, kind: "HIGH" });
      if (isLow) pivots.push({ index: i, price: c.low, kind: "LOW" });
    }
  }
  return pivots.sort((a, b) => a.index - b.index);
}

function averageTrueRange(candles: Candle[], endIndex: number): number | null {
  const start = Math.max(1, endIndex - ATR_PERIOD + 1);
  if (endIndex - start + 1 < ATR_PERIOD) return null;
  const ranges: number[] = [];
  for (let i = start; i <= endIndex; i++) {
    const current = candles[i];
    const previousClose = candles[i - 1].close;
    ranges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previousClose),
      Math.abs(current.low - previousClose)
    ));
  }
  const value = ranges.reduce((sum, item) => sum + item, 0) / ranges.length;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function unavailable(message = "Insufficient confirmed swing data for Fibonacci analysis."): FibonacciAnalysis {
  return {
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
    message,
  };
}

export function analyzeFibonacci(input: Candle[]): FibonacciAnalysis {
  if (!Array.isArray(input) || input.length < 40) return unavailable();

  if (input.some(candle => !validCandle(candle))) return unavailable("Invalid OHLC candle data; Fibonacci analysis was stopped.");
  const candles = [...input];
  if (candles.length < 40) return unavailable();

  for (let i = 1; i < candles.length; i++) {
    if (candles[i].time <= candles[i - 1].time) {
      return unavailable("Duplicate or out-of-order candle timestamps; Fibonacci analysis was stopped.");
    }
  }

  const pivots = findPivots(candles);
  const minimumIndex = Math.max(PIVOT_RADIUS, candles.length - LOOKBACK_CANDLES);
  const recentPivots = pivots.filter(pivot => pivot.index >= minimumIndex);
  if (recentPivots.length < 2) return unavailable();

  // Walk backward and select the most recent *qualifying* alternating impulse.
  // A tiny final zig-zag must not hide a meaningful confirmed swing immediately
  // before it. ATR is measured at the impulse endpoint to avoid look-ahead.
  let pair: [Pivot, Pivot] | null = null;
  let selectedATR: number | null = null;
  for (let i = recentPivots.length - 1; i > 0; i--) {
    const older = recentPivots[i - 1];
    const newer = recentPivots[i];
    if (older.kind === newer.kind) continue;

    const candidateRange = Math.abs(newer.price - older.price);
    const candidateATR = averageTrueRange(candles, newer.index);
    if (candidateATR !== null && candidateRange >= candidateATR * MIN_IMPULSE_ATR) {
      pair = [older, newer];
      selectedATR = candidateATR;
      break;
    }
  }
  if (!pair) {
    return unavailable("No recent alternating swing pair is large enough relative to ATR. A smaller final fluctuation is not treated as a valid impulse.");
  }

  const [start, end] = pair;
  const low = Math.min(start.price, end.price);
  const high = Math.max(start.price, end.price);
  const range = high - low;
  const atr = selectedATR;

  if (!Number.isFinite(range) || range <= 0 || atr === null) {
    return unavailable("The confirmed swing pair failed volatility validation.");
  }

  const direction = end.kind === "HIGH" ? "BULLISH" : "BEARISH";
  const levels = RETRACEMENTS.map(({ ratio, label }) => ({
    ratio,
    label,
    price: direction === "BULLISH"
      ? high - range * ratio
      : low + range * ratio,
  }));

  const currentPrice = candles[candles.length - 1].close;
  const rawDepth = direction === "BULLISH"
    ? (high - currentPrice) / range
    : (currentPrice - low) / range;
  const retracementDepth = Math.max(0, Math.min(1, rawDepth));
  // A small movement away from the impulse extreme is not yet a meaningful
  // pullback. This threshold labels a retracement in progress, not a respected
  // Fibonacci level; rejection/hold evidence is deliberately not inferred.
  const retracementStatus =
    direction === "BULLISH"
      ? currentPrice < low ? "INVALIDATED" : currentPrice > high ? "EXTENDED" : retracementDepth < 0.1 ? "IMPULSE_ACTIVE" : "RETRACING"
      : currentPrice > high ? "INVALIDATED" : currentPrice < low ? "EXTENDED" : retracementDepth < 0.1 ? "IMPULSE_ACTIVE" : "RETRACING";

  const nearestLevel = levels.reduce((best, level) =>
    Math.abs(level.price - currentPrice) < Math.abs(best.price - currentPrice)
      ? level
      : best
  );
  const distanceToNearest = Math.abs(nearestLevel.price - currentPrice);

  return {
    status: "READY",
    direction,
    retracementStatus,
    retracementDepth,
    swingLow: low,
    swingHigh: high,
    currentPrice,
    levels,
    nearestLevel,
    distanceToNearest,
    message: retracementStatus === "IMPULSE_ACTIVE"
      ? "Price remains close to the impulse extreme; a meaningful pullback has not yet developed."
      : retracementStatus === "INVALIDATED"
      ? "Price has broken beyond the impulse origin; this Fibonacci measurement is invalidated."
      : retracementStatus === "EXTENDED"
        ? "Price has moved beyond the impulse extreme; wait for a new confirmed swing before using these retracement levels."
        : "Levels use the latest meaningful confirmed alternating swing pair within the recent lookback. They are reference levels, not standalone entry signals.",
  };
}
