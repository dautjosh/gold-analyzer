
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
const MIN_CANDLES = 30;
const ATR_PERIOD = 14;

const GAP_ATR_MULTIPLIER = 0.08;
const SWEEP_ATR_TOLERANCE = 0.02;
const ORDER_BLOCK_LOOKBACK = 10;

function validCandle(c: SMCCandle): boolean {
  return (
    Number.isFinite(c.time) &&
    Number.isFinite(c.open) &&
    Number.isFinite(c.high) &&
    Number.isFinite(c.low) &&
    Number.isFinite(c.close) &&
    c.time > 0 &&
    c.low > 0 &&
    c.high >= c.low &&
    c.high >= Math.max(c.open, c.close) &&
    c.low <= Math.min(c.open, c.close)
  );
}

function calculateATR(candles: SMCCandle[]): number {
  const ranges: number[] = [];

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];

    ranges.push(
      Math.max(
        current.high - current.low,
        Math.abs(current.high - previous.close),
        Math.abs(current.low - previous.close)
      )
    );
  }

  const recent = ranges.slice(-ATR_PERIOD);

  if (recent.length < ATR_PERIOD) {
    return 0;
  }

  return (
    recent.reduce((sum, value) => sum + value, 0) /
    recent.length
  );
}

// Confirm swing points only after the required right-side candles exist.
function findSwings(candles: SMCCandle[]) {
  const highs: Swing[] = [];
  const lows: Swing[] = [];

  for (
    let i = SWING_LENGTH;
    i < candles.length - SWING_LENGTH;
    i++
  ) {
    const candidate = candles[i];

    const left = candles.slice(
      i - SWING_LENGTH,
      i
    );

    const right = candles.slice(
      i + 1,
      i + SWING_LENGTH + 1
    );

    const isHigh =
      left.every((c) => candidate.high > c.high) &&
      right.every((c) => candidate.high > c.high);

    const isLow =
      left.every((c) => candidate.low < c.low) &&
      right.every((c) => candidate.low < c.low);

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

    const availableHighs = highs.filter(
      (s) =>
        s.confirmedAt < i &&
        !brokenHighs.has(s.index)
    );

    const availableLows = lows.filter(
      (s) =>
        s.confirmedAt < i &&
        !brokenLows.has(s.index)
    );

    const latestHigh =
      availableHighs[availableHighs.length - 1];

    const latestLow =
      availableLows[availableLows.length - 1];

    const bullishBreak =
      latestHigh !== undefined &&
      previous.close <= latestHigh.price &&
      current.close > latestHigh.price;

    const bearishBreak =
      latestLow !== undefined &&
      previous.close >= latestLow.price &&
      current.close < latestLow.price;

    // Avoid recording contradictory breaks on the same candle.
    if (bullishBreak && bearishBreak) {
      continue;
    }

    if (bullishBreak && latestHigh) {
      const type =
        trend === "BEARISH" ? "CHoCH" : "BOS";

      events.push({
        type,
        direction: "BULLISH",
        price: latestHigh.price,
        time: current.time,
      });

      brokenHighs.add(latestHigh.index);
      trend = "BULLISH";
    } else if (bearishBreak && latestLow) {
      const type =
        trend === "BULLISH" ? "CHoCH" : "BOS";

      events.push({
        type,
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
  lows: Swing[],
  atr: number
): LiquiditySweep[] {
  const sweeps: LiquiditySweep[] = [];

  const sweptHighs = new Set<number>();
  const sweptLows = new Set<number>();

  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i];

    // Use only the most recent confirmed unswept swing high.
    const availableHighs = highs.filter(
      (s) =>
        s.confirmedAt < i &&
        !sweptHighs.has(s.index)
    );

    const latestHigh =
      availableHighs[availableHighs.length - 1];

    if (latestHigh) {
      const penetration =
        candle.high - latestHigh.price;

      if (
        penetration > 0 &&
        penetration <= Math.max(atr * 0.02, 0.01) &&
        candle.close < latestHigh.price
      ) {
        sweeps.push({
          direction: "BEARISH",
          level: latestHigh.price,
          time: candle.time,
          wick: candle.high,
        });

        sweptHighs.add(latestHigh.index);
      }
    }

    // Use only the most recent confirmed unswept swing low.
    const availableLows = lows.filter(
      (s) =>
        s.confirmedAt < i &&
        !sweptLows.has(s.index)
    );

    const latestLow =
      availableLows[availableLows.length - 1];

    if (latestLow) {
      const penetration =
        latestLow.price - candle.low;

      if (
        penetration > 0 &&
        penetration <= Math.max(atr * 0.02, 0.01) &&
        candle.close > latestLow.price
      ) {
        sweeps.push({
          direction: "BULLISH",
          level: latestLow.price,
          time: candle.time,
          wick: candle.low,
        });

        sweptLows.add(latestLow.index);
      }
    }
  }

  return sweeps;
}

function detectFairValueGaps(
  candles: SMCCandle[],
  minimumGap: number
): FairValueGap[] {
  const gaps: FairValueGap[] = [];

  for (let i = 2; i < candles.length; i++) {
    const first = candles[i - 2];
    const middle = candles[i - 1];
    const current = candles[i];

    // Bullish FVG: three-candle upward imbalance.
    const bullishGap = current.low - first.high;

    if (
      bullishGap >= minimumGap &&
      middle.close > middle.open
    ) {
      const bottom = first.high;
      const top = current.low;

      // Full mitigation means price has crossed the entire zone.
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

    // Bearish FVG: three-candle downward imbalance.
    const bearishGap = first.low - current.high;

    if (
      bearishGap >= minimumGap &&
      middle.close < middle.open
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

  // Remove exact duplicate detections.
  const unique = new Map<string, FairValueGap>();

  for (const gap of gaps) {
    const key = [
      gap.direction,
      gap.time,
      gap.top.toFixed(5),
      gap.bottom.toFixed(5),
    ].join("|");

    unique.set(key, gap);
  }

  return Array.from(unique.values());
}

function detectOrderBlocks(
  candles: SMCCandle[],
  structure: StructureEvent[]
): OrderBlock[] {
  const blocks: OrderBlock[] = [];
  const usedCandles = new Set<string>();

  for (let eventNumber = 0; eventNumber < structure.length; eventNumber++) {
    const event = structure[eventNumber];

    const eventIndex = candles.findIndex(
      (c) => c.time === event.time
    );

    if (eventIndex < 1) continue;

    const previousEventIndex =
      eventNumber > 0
        ? candles.findIndex(
            (c) => c.time === structure[eventNumber - 1].time
          )
        : -1;

    const start = Math.max(
      0,
      eventIndex - ORDER_BLOCK_LOOKBACK,
      previousEventIndex + 1
    );

    let selected: SMCCandle | undefined;

    for (let i = eventIndex - 1; i >= start; i--) {
      const candle = candles[i];

      const opposite =
        event.direction === "BULLISH"
          ? candle.close < candle.open
          : candle.close > candle.open;

      if (opposite) {
        selected = candle;
        break;
      }
    }

    if (!selected) continue;

    const key = [
      event.direction,
      selected.time,
      selected.high.toFixed(5),
      selected.low.toFixed(5),
    ].join("|");

    if (usedCandles.has(key)) continue;

    usedCandles.add(key);

    const mitigated = candles
      .slice(eventIndex + 1)
      .some((c) =>
        event.direction === "BULLISH"
          ? c.low <= selected!.low
          : c.high >= selected!.high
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

export function analyzeSMC(
  input: SMCCandle[]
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

  const candles = input
    .filter(validCandle)
    .sort((a, b) => a.time - b.time);

  if (candles.length < MIN_CANDLES) {
    return empty;
  }

  // Reject duplicate or non-increasing timestamps.
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].time <= candles[i - 1].time) {
      return empty;
    }
  }

  const atr = calculateATR(candles);

  if (!Number.isFinite(atr) || atr <= 0) {
    return empty;
  }

  const { highs, lows } = findSwings(candles);

  const structure = detectStructure(
    candles,
    highs,
    lows
  );

  const fairValueGaps = detectFairValueGaps(
    candles,
    atr * GAP_ATR_MULTIPLIER
  );

  const liquiditySweeps = detectLiquiditySweeps(
    candles,
    highs,
    lows,
    atr
  );

  const orderBlocks = detectOrderBlocks(
    candles,
    structure
  );

  const latestEvent = structure[structure.length - 1];

  const trend = latestEvent
    ? latestEvent.direction
    : "RANGING";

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
