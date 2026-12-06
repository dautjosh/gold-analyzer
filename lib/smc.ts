export type SMCCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

export type StructureEvent = {
  type: "BOS" | "CHoCH";
  direction: "BULLISH" | "BEARISH";
  price: number;
  time: number;
};

export type FairValueGap = {
  direction: "BULLISH" | "BEARISH";
  top: number;
  bottom: number;
  midpoint: number;
  time: number;
  mitigated: boolean;
};

export type LiquiditySweep = {
  direction: "BULLISH" | "BEARISH";
  level: number;
  time: number;
  wick: number;
};

export type OrderBlock = {
  direction: "BULLISH" | "BEARISH";
  high: number;
  low: number;
  time: number;
  mitigated: boolean;
};

export type SMCAnalysis = {
  status: "READY" | "INSUFFICIENT_DATA";
  trend: "BULLISH" | "BEARISH" | "RANGING" | "UNKNOWN";
  structure: StructureEvent[];
  fairValueGaps: FairValueGap[];
  liquiditySweeps: LiquiditySweep[];
  orderBlocks: OrderBlock[];
  swingHighs: number[];
  swingLows: number[];
};

type Swing = {
  index: number;
  price: number;
  confirmedAt: number;
};

const SWING_LENGTH = 3;
const MIN_CANDLES = 50;
const ATR_PERIOD = 14;
const ORDER_BLOCK_LOOKBACK = 10;

// Require a meaningful imbalance, not a tiny price gap.
const FVG_ATR_MULTIPLIER = 0.15;

// Require a meaningful displacement candle.
const DISPLACEMENT_ATR_MULTIPLIER = 0.5;

// Ignore tiny breaks around a swing level.
const STRUCTURE_BREAK_ATR_BUFFER = 0.05;

// A sweep cannot be an ordinary close-through breakout.
const MAX_SWEEP_PENETRATION_ATR = 0.5;
const MIN_SWEEP_PENETRATION_ATR = 0.02;

function validCandle(c: SMCCandle): boolean {
  return (
    Number.isFinite(c.time) &&
    Number.isFinite(c.open) &&
    Number.isFinite(c.high) &&
    Number.isFinite(c.low) &&
    Number.isFinite(c.close) &&
    c.time > 0 &&
    c.open > 0 &&
    c.close > 0 &&
    c.low > 0 &&
    c.high >= c.low &&
    c.high >= Math.max(c.open, c.close) &&
    c.low <= Math.min(c.open, c.close)
  );
}

function trueRange(
  current: SMCCandle,
  previous: SMCCandle
): number {
  return Math.max(
    current.high - current.low,
    Math.abs(current.high - previous.close),
    Math.abs(current.low - previous.close)
  );
}

// ATR calculated only from candles available at the requested index.
function atrAt(
  candles: SMCCandle[],
  index: number
): number {
  const start = Math.max(1, index - ATR_PERIOD + 1);
  const ranges: number[] = [];

  for (let i = start; i <= index; i++) {
    ranges.push(
      trueRange(candles[i], candles[i - 1])
    );
  }

  if (ranges.length < ATR_PERIOD) {
    return 0;
  }

  return (
    ranges.reduce((sum, value) => sum + value, 0) /
    ranges.length
  );
}

function findSwings(candles: SMCCandle[]) {
  const highs: Swing[] = [];
  const lows: Swing[] = [];

  for (
    let i = SWING_LENGTH;
    i < candles.length - SWING_LENGTH;
    i++
  ) {
    const candidate = candles[i];

    let isHigh = true;
    let isLow = true;

    for (let j = i - SWING_LENGTH; j <= i + SWING_LENGTH; j++) {
      if (j === i) continue;

      if (candles[j].high >= candidate.high) {
        isHigh = false;
      }

      if (candles[j].low <= candidate.low) {
        isLow = false;
      }

      if (!isHigh && !isLow) break;
    }

    if (isHigh) {
      highs.push({
        index: i,
        price: candidate.high,
        confirmedAt: i + SWING_LENGTH,
      });
    }

    if (isLow) {
      lows.push({
        index: i,
        price: candidate.low,
        confirmedAt: i + SWING_LENGTH,
      });
    }
  }

  return { highs, lows };
}

function latestAvailableConfirmedSwing(
  swings: Swing[],
  index: number,
  consumed: Set<number>,
  maximumAgeBars = Number.POSITIVE_INFINITY
): Swing | undefined {
  for (let i = swings.length - 1; i >= 0; i--) {
    const swing = swings[i];
    if (
      swing.confirmedAt < index &&
      index - swing.confirmedAt <= maximumAgeBars &&
      !consumed.has(swing.index)
    ) {
      return swing;
    }
  }
  return undefined;
}

function detectStructure(
  candles: SMCCandle[],
  highs: Swing[],
  lows: Swing[]
): StructureEvent[] {
  const events: StructureEvent[] = [];

  const brokenHighs = new Set<number>();
  const brokenLows = new Set<number>();

  let trend: "BULLISH" | "BEARISH" | "RANGING" =
    "RANGING";

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];
    const atr = atrAt(candles, i);

    if (atr <= 0) continue;

    const buffer = Math.max(
      atr * STRUCTURE_BREAK_ATR_BUFFER,
      current.close * 0.00001
    );

    const latestHigh = latestAvailableConfirmedSwing(highs, i, brokenHighs);
    const latestLow = latestAvailableConfirmedSwing(lows, i, brokenLows);

    const bullishBreak =
      latestHigh !== undefined &&
      !brokenHighs.has(latestHigh.index) &&
      previous.close <= latestHigh.price + buffer &&
      current.close > latestHigh.price + buffer;

    const bearishBreak =
      latestLow !== undefined &&
      !brokenLows.has(latestLow.index) &&
      previous.close >= latestLow.price - buffer &&
      current.close < latestLow.price - buffer;

    // A single candle cannot establish two opposing breaks.
    if (bullishBreak && bearishBreak) {
      continue;
    }

    if (bullishBreak && latestHigh) {
      events.push({
        type: trend === "BEARISH" ? "CHoCH" : "BOS",
        direction: "BULLISH",
        price: latestHigh.price,
        time: current.time,
      });

      brokenHighs.add(latestHigh.index);
      trend = "BULLISH";
    } else if (bearishBreak && latestLow) {
      events.push({
        type: trend === "BULLISH" ? "CHoCH" : "BOS",
        direction: "BEARISH",
        price: latestLow.price,
        time: current.time,
      });

      brokenLows.add(latestLow.index);
      trend = "BEARISH";
    }
  }

  return events;
}

function detectLiquiditySweeps(
  candles: SMCCandle[],
  highs: Swing[],
  lows: Swing[]
): LiquiditySweep[] {
  const sweeps: LiquiditySweep[] = [];

  const consumedHighs = new Set<number>();
  const consumedLows = new Set<number>();

  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i];
    const atr = atrAt(candles, i);

    if (atr <= 0) continue;

    // Sweeps should reference nearby, still-relevant liquidity rather than
    // repeatedly treating very old swing levels as current pools.
    const latestHigh = latestAvailableConfirmedSwing(highs, i, consumedHighs, 40);
    const latestLow = latestAvailableConfirmedSwing(lows, i, consumedLows, 40);

    let bearishSweep = false;
    let bullishSweep = false;

    if (
      latestHigh &&
      !consumedHighs.has(latestHigh.index)
    ) {
      const penetration = candle.high - latestHigh.price;

      const minimumPenetration = Math.max(
        atr * MIN_SWEEP_PENETRATION_ATR,
        candle.close * 0.000005
      );

      const maximumPenetration =
        atr * MAX_SWEEP_PENETRATION_ATR;

      // Price trades above the high but closes back below it.
      bearishSweep =
        penetration >= minimumPenetration &&
        penetration <= maximumPenetration &&
        candle.close < latestHigh.price;

      // A close above the level invalidates the old liquidity level.
      if (candle.close > latestHigh.price) {
        consumedHighs.add(latestHigh.index);
      }

      if (bearishSweep) consumedHighs.add(latestHigh.index);
    }

    if (
      latestLow &&
      !consumedLows.has(latestLow.index)
    ) {
      const penetration = latestLow.price - candle.low;

      const minimumPenetration = Math.max(
        atr * MIN_SWEEP_PENETRATION_ATR,
        candle.close * 0.000005
      );

      const maximumPenetration =
        atr * MAX_SWEEP_PENETRATION_ATR;

      // Price trades below the low but closes back above it.
      bullishSweep =
        penetration >= minimumPenetration &&
        penetration <= maximumPenetration &&
        candle.close > latestLow.price;

      if (candle.close < latestLow.price) {
        consumedLows.add(latestLow.index);
      }

      if (bullishSweep) consumedLows.add(latestLow.index);
    }

    // A wide outside candle can pierce both sides of the range. It is
    // ambiguous, so consume both tested liquidity levels but record neither
    // side as a directional sweep.
    if (bullishSweep && bearishSweep) {
      if (latestHigh) consumedHighs.add(latestHigh.index);
      if (latestLow) consumedLows.add(latestLow.index);
      continue;
    }

    if (bearishSweep && latestHigh) {
      sweeps.push({
        direction: "BEARISH",
        level: latestHigh.price,
        time: candle.time,
        wick: candle.high,
      });
    } else if (bullishSweep && latestLow) {
      sweeps.push({
        direction: "BULLISH",
        level: latestLow.price,
        time: candle.time,
        wick: candle.low,
      });
    }
  }

  return sweeps;
}

function detectFairValueGaps(
  candles: SMCCandle[]
): FairValueGap[] {
  const gaps: FairValueGap[] = [];

  for (let i = 2; i < candles.length; i++) {
    const first = candles[i - 2];
    const middle = candles[i - 1];
    const current = candles[i];

    const atr = atrAt(candles, i - 1);

    if (atr <= 0) continue;

    const minimumGap = Math.max(
      atr * FVG_ATR_MULTIPLIER,
      middle.close * 0.00001
    );

    const middleBody = Math.abs(
      middle.close - middle.open
    );

    const strongDisplacement =
      middleBody >= atr * DISPLACEMENT_ATR_MULTIPLIER;

    const middleRange = middle.high - middle.low;

    if (middleRange <= 0) continue;

    const closePosition =
      (middle.close - middle.low) / middleRange;

    // Bullish FVG.
    const bullishGap = current.low - first.high;

    if (
      bullishGap >= minimumGap &&
      middle.close > middle.open &&
      strongDisplacement &&
      closePosition >= 0.7
    ) {
      const bottom = first.high;
      const top = current.low;

      const mitigated = candles
        .slice(i + 1)
        .some((c) => c.low <= bottom);

      gaps.push({
        direction: "BULLISH",
        top,
        bottom,
        midpoint: (top + bottom) / 2,
        time: middle.time,
        mitigated,
      });
    }

    // Bearish FVG.
    const bearishGap = first.low - current.high;

    if (
      bearishGap >= minimumGap &&
      middle.close < middle.open &&
      strongDisplacement &&
      closePosition <= 0.3
    ) {
      const bottom = current.high;
      const top = first.low;

      const mitigated = candles
        .slice(i + 1)
        .some((c) => c.high >= top);

      gaps.push({
        direction: "BEARISH",
        top,
        bottom,
        midpoint: (top + bottom) / 2,
        time: middle.time,
        mitigated,
      });
    }
  }

  return gaps;
}

function detectOrderBlocks(
  candles: SMCCandle[],
  structure: StructureEvent[]
): OrderBlock[] {
  const blocks: OrderBlock[] = [];
  const usedCandles = new Set<number>();

  for (const event of structure) {
    const eventIndex = candles.findIndex(
      (c) => c.time === event.time
    );

    if (eventIndex < 1) continue;

    const atr = atrAt(candles, eventIndex);

    if (atr <= 0) continue;

    const start = Math.max(
      0,
      eventIndex - ORDER_BLOCK_LOOKBACK
    );

    let selectedIndex = -1;

    // Find the last opposite candle immediately preceding the break.
    for (let i = eventIndex - 1; i >= start; i--) {
      const candle = candles[i];

      const opposite =
        event.direction === "BULLISH"
          ? candle.close < candle.open
          : candle.close > candle.open;

      if (opposite) {
        selectedIndex = i;
        break;
      }
    }

    if (selectedIndex < 0) continue;
    if (usedCandles.has(selectedIndex)) continue;

    const selected = candles[selectedIndex];

    const candleRange = selected.high - selected.low;

    // Ignore exceptionally large candles as poor-quality zones.
    if (candleRange > atr * 2.5) continue;

    usedCandles.add(selectedIndex);

    const mitigated = candles
      .slice(eventIndex + 1)
      .some((c) =>
        event.direction === "BULLISH"
          ? c.low <= selected.low
          : c.high >= selected.high
      );

    blocks.push({
      direction: event.direction,
      high: selected.high,
      low: selected.low,
      time: selected.time,
      mitigated,
    });
  }

  return blocks;
}

function overlapRatio(
  aLow: number,
  aHigh: number,
  bLow: number,
  bHigh: number
): number {
  const intersection = Math.max(0, Math.min(aHigh, bHigh) - Math.max(aLow, bLow));
  const smallerWidth = Math.min(aHigh - aLow, bHigh - bLow);
  return smallerWidth > 0 ? intersection / smallerWidth : 0;
}

// Keep the newest distinct zones. Overlapping same-direction detections are
// often repeated descriptions of one price area, not independent evidence.
function deduplicateFairValueGaps(gaps: FairValueGap[]): FairValueGap[] {
  const newestFirst = [...gaps].sort((a, b) => b.time - a.time);
  const selected: FairValueGap[] = [];
  for (const gap of newestFirst) {
    const duplicate = selected.some(existing =>
      existing.direction === gap.direction &&
      overlapRatio(existing.bottom, existing.top, gap.bottom, gap.top) >= 0.8
    );
    if (!duplicate) selected.push(gap);
    if (selected.length >= 30) break;
  }
  return selected;
}

function deduplicateOrderBlocks(blocks: OrderBlock[]): OrderBlock[] {
  const newestFirst = [...blocks].sort((a, b) => b.time - a.time);
  const selected: OrderBlock[] = [];
  for (const block of newestFirst) {
    const duplicate = selected.some(existing =>
      existing.direction === block.direction &&
      overlapRatio(existing.low, existing.high, block.low, block.high) >= 0.8
    );
    if (!duplicate) selected.push(block);
    if (selected.length >= 25) break;
  }
  return selected;
}

export function analyzeSMC(
  input: SMCCandle[],
  maxStructureAgeSeconds = Number.POSITIVE_INFINITY
): SMCAnalysis {
  const empty: SMCAnalysis = {
    status: "INSUFFICIENT_DATA",
    trend: "UNKNOWN",
    structure: [],
    fairValueGaps: [],
    liquiditySweeps: [],
    orderBlocks: [],
    swingHighs: [],
    swingLows: [],
  };

  if (!Array.isArray(input)) return empty;

  if (input.some(candle => !validCandle(candle))) return empty;

  const candles = [...input];

  if (candles.length < MIN_CANDLES) {
    return empty;
  }

  // Keep the provider's chronological sequence intact; never repair an
  // ordering defect silently before detecting price-action events.
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].time <= candles[i - 1].time) {
      return empty;
    }
  }

  const latestATR = atrAt(
    candles,
    candles.length - 1
  );

  if (!Number.isFinite(latestATR) || latestATR <= 0) {
    return empty;
  }

  const { highs, lows } = findSwings(candles);

  const structure = detectStructure(
    candles,
    highs,
    lows
  );

  const fairValueGaps = deduplicateFairValueGaps(
    detectFairValueGaps(candles)
  );

  const liquiditySweeps = detectLiquiditySweeps(
    candles,
    highs,
    lows
  );

  const orderBlocks = deduplicateOrderBlocks(
    detectOrderBlocks(candles, structure)
  );

  const latestEvent = structure[structure.length - 1];
  const latestCandleTime = candles[candles.length - 1].time;
  const structureAge = latestEvent
    ? latestCandleTime - latestEvent.time
    : Number.POSITIVE_INFINITY;

  // Do not label an old break as the current trend. Callers may supply a
  // timeframe-aware freshness window; UNKNOWN means no recent break confirmed.
  const trend =
    latestEvent &&
    Number.isFinite(structureAge) &&
    structureAge >= 0 &&
    structureAge <= maxStructureAgeSeconds
      ? latestEvent.direction
      : "UNKNOWN";

  return {
    status: "READY",
    trend,
    structure,
    fairValueGaps,
    liquiditySweeps,
    orderBlocks,
    swingHighs: highs.map((s) => s.price),
    swingLows: lows.map((s) => s.price),
  };
        }
