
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
const MAX_EVENTS = 50;
const ATR_PERIOD = 14;
const GAP_ATR_MULTIPLIER = 0.05;

function validCandle(c: SMCCandle): boolean {
  return (
    Number.isFinite(c.time) &&
    Number.isFinite(c.open) &&
    Number.isFinite(c.high) &&
    Number.isFinite(c.low) &&
    Number.isFinite(c.close) &&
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
  if (recent.length === 0) return 0;

  return recent.reduce((sum, value) => sum + value, 0) / recent.length;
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

    const left = candles.slice(i - SWING_LENGTH, i);
    const right = candles.slice(i + 1, i + SWING_LENGTH + 1);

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

  let trend: "BULLISH" | "BEARISH" | "RANGING" = "RANGING";

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];

    const availableHighs = highs.filter(
      (s) => s.confirmedAt < i && !brokenHighs.has(s.index)
    );

    const availableLows = lows.filter(
      (s) => s.confirmedAt < i && !brokenLows.has(s.index)
    );

    const high = availableHighs[availableHighs.length - 1];
    const low = availableLows[availableLows.length - 1];

    const bullishBreak =
      high &&
      previous.close <= high.price &&
      current.close > high.price;

    const bearishBreak =
      low &&
      previous.close >= low.price &&
      current.close < low.price;

    if (bullishBreak && high) {
      const type = trend === "BEARISH" ? "CHoCH" : "BOS";

      events.push({
        type,
        direction: "BULLISH",
        price: high.price,
        time: current.time,
      });

      brokenHighs.add(high.index);
      trend = "BULLISH";
    } else if (bearishBreak && low) {
      const type = trend === "BULLISH" ? "CHoCH" : "BOS";

      events.push({
        type,
        direction: "BEARISH",
        price: low.price,
        time: current.time,
      });

      brokenLows.add(low.index);
      trend = "BEARISH";
    }
  }

  return events.slice(-MAX_EVENTS);
}

function detectLiquiditySweeps(
  candles: SMCCandle[],
  highs: Swing[],
  lows: Swing[]
): LiquiditySweep[] {
  const sweeps: LiquiditySweep[] = [];
  const sweptHighs = new Set<number>();
  const sweptLows = new Set<number>();

  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i];

    for (const swing of highs) {
      if (
        swing.confirmedAt >= i ||
        sweptHighs.has(swing.index)
      ) {
        continue;
      }

      if (
        candle.high > swing.price &&
        candle.close < swing.price
      ) {
        sweeps.push({
          direction: "BEARISH",
          level: swing.price,
          time: candle.time,
          wick: candle.high,
        });

        sweptHighs.add(swing.index);
      }
    }

    for (const swing of lows) {
      if (
        swing.confirmedAt >= i ||
        sweptLows.has(swing.index)
      ) {
        continue;
      }

      if (
        candle.low < swing.price &&
        candle.close > swing.price
      ) {
        sweeps.push({
          direction: "BULLISH",
          level: swing.price,
          time: candle.time,
          wick: candle.low,
        });

        sweptLows.add(swing.index);
      }
    }
  }

  return sweeps.slice(-MAX_EVENTS);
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

    // Bullish imbalance
    if (current.low - first.high >= minimumGap) {
      const bottom = first.high;
      const top = current.low;

      const mitigated = candles
        .slice(i + 1)
        .some((c) => c.low <= top);

      gaps.push({
        direction: "BULLISH",
        top,
        bottom,
        midpoint: (top + bottom) / 2,
        time: middle.time,
        mitigated,
      });
    }

    // Bearish imbalance
    if (first.low - current.high >= minimumGap) {
      const bottom = current.high;
      const top = first.low;

      const mitigated = candles
        .slice(i + 1)
        .some((c) => c.high >= bottom);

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

  return gaps.slice(-MAX_EVENTS);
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

    if (eventIndex < 1) continue;

    const start = Math.max(0, eventIndex - 10);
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

    const mitigated = candles
      .slice(eventIndex + 1)
      .some(
        (c) =>
          c.low <= selected!.high &&
          c.high >= selected!.low
      );

    blocks.push({
      direction: event.direction,
      high: selected.high,
      low: selected.low,
      time: selected.time,
      mitigated,
    });
  }

  return blocks.slice(-MAX_EVENTS);
}

export function analyzeSMC(input: SMCCandle[]): SMCAnalysis {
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

  if (candles.length < MIN_CANDLES) return empty;

  // Duplicate timestamps make candle sequencing ambiguous.
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].time <= candles[i - 1].time) {
      return empty;
    }
  }

  const { highs, lows } = findSwings(candles);
  const structure = detectStructure(candles, highs, lows);
  const atr = calculateATR(candles);

  const fairValueGaps = detectFairValueGaps(
    candles,
    atr * GAP_ATR_MULTIPLIER
  );

  const liquiditySweeps = detectLiquiditySweeps(
    candles,
    highs,
    lows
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
