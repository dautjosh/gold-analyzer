import type { Candle } from "./indicators";

export type FibonacciLevel = {
  ratio: number;
  price: number;
  label: string;
};

export type FibonacciAnalysis = {
  status: "READY" | "INSUFFICIENT_DATA";
  direction: "BULLISH" | "BEARISH" | "UNKNOWN";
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
const RETRACEMENTS = [
  { ratio: 0.382, label: "38.2%" },
  { ratio: 0.5, label: "50.0%" },
  { ratio: 0.618, label: "61.8%" },
  { ratio: 0.786, label: "78.6%" },
];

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
    if (isHigh) pivots.push({ index: i, price: c.high, kind: "HIGH" });
    if (isLow) pivots.push({ index: i, price: c.low, kind: "LOW" });
  }
  return pivots.sort((a, b) => a.index - b.index);
}

export function analyzeFibonacci(input: Candle[]): FibonacciAnalysis {
  const unavailable: FibonacciAnalysis = {
    status: "INSUFFICIENT_DATA",
    direction: "UNKNOWN",
    swingLow: null,
    swingHigh: null,
    currentPrice: null,
    levels: [],
    nearestLevel: null,
    distanceToNearest: null,
    message: "Insufficient confirmed swing data for Fibonacci analysis.",
  };
  if (!Array.isArray(input) || input.length < 30) return unavailable();

  const candles = [...input]
    .filter((c) =>
      Number.isFinite(c.time) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close) &&
      c.high >= c.low &&
      c.low > 0
    )
    .sort((a, b) => a.time - b.time);

  if (candles.length < 30) return unavailable();
  const pivots = findPivots(candles);
  if (pivots.length < 2) return unavailable();

  // Use the most recent confirmed pair of alternating pivots as the measured impulse.
  let pair: [Pivot, Pivot] | null = null;
  for (let i = pivots.length - 1; i > 0; i--) {
    const newer = pivots[i];
    const older = pivots[i - 1];
    if (newer.kind !== older.kind && newer.index < candles.length - PIVOT_RADIUS) {
      pair = [older, newer];
      break;
    }
  }
  if (!pair) return unavailable();

  const [start, end] = pair;
  const low = Math.min(start.price, end.price);
  const high = Math.max(start.price, end.price);
  const range = high - low;
  if (!Number.isFinite(range) || range <= 0) return unavailable();

  const direction = end.kind === "HIGH" ? "BULLISH" : "BEARISH";
  const levels = RETRACEMENTS.map(({ ratio, label }) => ({
    ratio,
    label,
    price: direction === "BULLISH"
      ? high - range * ratio
      : low + range * ratio,
  }));
  const currentPrice = candles[candles.length - 1].close;
  const nearestLevel = levels.reduce((best, level) =>
    Math.abs(level.price - currentPrice) < Math.abs(best.price - currentPrice)
      ? level
      : best
  );
  const distanceToNearest = Math.abs(nearestLevel.price - currentPrice);

  return {
    status: "READY",
    direction,
    swingLow: low,
    swingHigh: high,
    currentPrice,
    levels,
    nearestLevel,
    distanceToNearest,
    message: "Levels are measured from the latest confirmed alternating swing pair; they are reference zones, not entry signals.",
  };
}
