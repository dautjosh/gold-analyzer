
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

const SWING_LENGTH = 3;
const MAX_EVENTS = 20;
const MIN_GAP_SIZE = 0;

function isValidCandle(c: SMCCandle): boolean {
  return (
    Number.isFinite(c.time) &&
    Number.isFinite(c.open) &&
    Number.isFinite(c.high) &&
    Number.isFinite(c.low) &&
    Number.isFinite(c.close) &&
    c.high >= Math.max(c.open, c.close, c.low) &&
    c.low <= Math.min(c.open, c.close, c.high)
  );
}

function findSwings(candles: SMCCandle[]) {
  const highs: number[] = [];
  const lows: number[] = [];

  for (
    let i = SWING_LENGTH;
    i < candles.length - SWING_LENGTH;
    i++
  ) {
    const current = candles[i];
    const left = candles.slice(i - SWING_LENGTH, i);
    const right = candles.slice(i + 1, i + SWING_LENGTH + 1);

    const isHigh = [...left, ...right].every(
      (c) => current.high > c.high
    );

    const isLow = [...left, ...right].every(
      (c) => current.low < c.low
    );

    if (isHigh) highs.push(i);
    if (isLow) lows.push(i);
  }

  return { highs, lows };
}

function detectStructure(
  candles: SMCCandle[],
  swingHighs: number[],
  swingLows: number[]
): StructureEvent[] {
  const events: StructureEvent[] = [];
  let trend: "BULLISH" | "BEARISH" | "UNKNOWN" = "UNKNOWN";

  const levels = [
    ...swingHighs.map((index) => ({
      index,
      direction: "BULLISH" as const,
      price: candles[index].high,
    })),
    ...swingLows.map((index) => ({
      index,
      direction: "BEARISH" as const,
      price: candles[index].low,
    })),
  ].sort((a, b) => a.index - b.index);

  const broken = new Set<number>();

  for (let i = 0; i < candles.length; i++) {
    for (const level of levels) {
      if (level.index >= i || broken.has(level.index)) continue;

      const candle = candles[i];

      const crossed =
        level.direction === "BULLISH"
          ? candle.close > level.price && candles[i - 1]?.close <= level.price
          : candle.close < level.price && candles[i - 1]?.close >= level.price;

      if (!crossed) continue;

      broken.add(level.index);

      const type =
        trend === "UNKNOWN" || trend === level.direction
          ? "BOS"
          : "CHoCH";

      events.push({
        type,
        direction: level.direction,
        price: level.price,
        time: candle.time,
      });

      trend = level.direction;
    }
  }

  return events.slice(-MAX_EVENTS);
}

function detectFairValueGaps(
  candles: SMCCandle[]
): FairValueGap[] {
  const gaps: FairValueGap[] = [];

  for (let i = 2; i < candles.length; i++) {
    const first = candles[i - 2];
    const middle = candles[i - 1];
    const third = candles[i];

    // Bullish imbalance
    if (
      third.low > first.high &&
      third.low - first.high >= MIN_GAP_SIZE
    ) {
      const bottom = first.high;
      const top = third.low;

      gaps.push({
        direction: "BULLISH",
        top,
        bottom,
        midpoint: (top + bottom) / 2,
        time: middle.time,
        mitigated: candles.slice(i + 1).some(
          (c) => c.low <= bottom
        ),
      });
    }

    // Bearish imbalance
    if (
      third.high < first.low &&
      first.low - third.high >= MIN_GAP_SIZE
    ) {
      const bottom = third.high;
      const top = first.low;

      gaps.push({
        direction: "BEARISH",
        top,
        bottom,
        midpoint: (top + bottom) / 2,
        time: middle.time,
        mitigated: candles.slice(i + 1).some(
          (c) => c.high >= top
        ),
      });
    }
  }

  return gaps.slice(-MAX_EVENTS);
}

function detectLiquiditySweeps(
  candles: SMCCandle[],
  swingHighs: number[],
  swingLows: number[]
): LiquiditySweep[] {
  const sweeps: LiquiditySweep[] = [];

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];

    for (const index of swingHighs) {
      if (index >= i) continue;

      const level = candles[index].high;

      if (candle.high > level && candle.close < level) {
        sweeps.push({
          direction: "BEARISH",
          level,
          time: candle.time,
          wick: candle.high,
        });
      }
    }

    for (const index of swingLows) {
      if (index >= i) continue;

      const level = candles[index].low;

      if (candle.low < level && candle.close > level) {
        sweeps.push({
          direction: "BULLISH",
          level,
          time: candle.time,
          wick: candle.low,
        });
      }
    }
  }

  return sweeps.slice(-MAX_EVENTS);
}

function detectOrderBlocks(
  candles: SMCCandle[],
  structure: StructureEvent[]
): OrderBlock[] {
  const blocks: OrderBlock[] = [];

  for (const event of structure) {
    const eventIndex = candles.findIndex(
      (c) => c.time === event.time
    );

    if (eventIndex <= 0) continue;

    const searchStart = Math.max(0, eventIndex - 10);
    let origin = -1;

    for (let i = eventIndex - 1; i >= searchStart; i--) {
      const candle = candles[i];

      const isOpposite =
        event.direction === "BULLISH"
          ? candle.close < candle.open
          : candle.close > candle.open;

      if (isOpposite) {
        origin = i;
        break;
      }
    }

    if (origin === -1) continue;

    const block = candles[origin];

    blocks.push({
      direction: event.direction,
      high: block.high,
      low: block.low,
      time: block.time,
      mitigated: candles.slice(eventIndex + 1).some(
        (c) =>
          c.low <= block.high &&
          c.high >= block.low
      ),
    });
  }

  return blocks.slice(-MAX_EVENTS);
}

export function analyzeSMC(
  input: SMCCandle[]
): SMCAnalysis {
  const candles = input
    .filter(isValidCandle)
    .sort((a, b) => a.time - b.time);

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

  if (candles.length < 30) return empty;

  const { highs, lows } = findSwings(candles);

  const structure = detectStructure(candles, highs, lows);

  const fairValueGaps = detectFairValueGaps(candles);

  const liquiditySweeps = detectLiquiditySweeps(
    candles,
    highs,
    lows
  );

  const orderBlocks = detectOrderBlocks(
    candles,
    structure
  );

  const latestDirection = structure.at(-1)?.direction;

  return {
    status: "READY",
    trend: latestDirection ?? "RANGING",
    structure,
    fairValueGaps,
    liquiditySweeps,
    orderBlocks,
    swingHighs: highs.map((i) => candles[i].high),
    swingLows: lows.map((i) => candles[i].low),
  };
}
