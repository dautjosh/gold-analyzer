
export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
};

export type IndicatorResult = {
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  rsi14: number | null;
  macd: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  atr14: number | null;
  adx14: number | null;
  status: "READY" | "INSUFFICIENT_DATA";
};

const MIN_CANDLES = 50;
const PERIOD = 14;

function emptyResult(): IndicatorResult {
  return {
    ema20: null,
    ema50: null,
    ema200: null,
    rsi14: null,
    macd: null,
    macdSignal: null,
    macdHistogram: null,
    atr14: null,
    adx14: null,
    status: "INSUFFICIENT_DATA",
  };
}

function isValidCandle(c: Candle): boolean {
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

function emaSeries(
  values: number[],
  period: number
): (number | null)[] {
  const result: (number | null)[] = Array(values.length).fill(null);

  if (values.length < period) return result;

  const multiplier = 2 / (period + 1);

  let previous =
    values.slice(0, period).reduce((sum, value) => sum + value, 0) /
    period;

  result[period - 1] = previous;

  for (let i = period; i < values.length; i++) {
    previous =
      values[i] * multiplier +
      previous * (1 - multiplier);

    result[i] = previous;
  }

  return result;
}

function rsiWilder(
  values: number[],
  period = PERIOD
): number | null {
  if (values.length <= period) return null;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];

    gains += Math.max(change, 0);
    losses += Math.max(-change, 0);
  }

  let averageGain = gains / period;
  let averageLoss = losses / period;

  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];

    averageGain =
      (averageGain * (period - 1) + Math.max(change, 0)) /
      period;

    averageLoss =
      (averageLoss * (period - 1) + Math.max(-change, 0)) /
      period;
  }

  if (averageGain === 0 && averageLoss === 0) return 50;
  if (averageLoss === 0) return 100;
  if (averageGain === 0) return 0;

  const rs = averageGain / averageLoss;

  return 100 - 100 / (1 + rs);
}

function calculateTrueRanges(candles: Candle[]): number[] {
  const ranges = Array(candles.length).fill(0);

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previousClose = candles[i - 1].close;

    ranges[i] = Math.max(
      current.high - current.low,
      Math.abs(current.high - previousClose),
      Math.abs(current.low - previousClose)
    );
  }

  return ranges;
}

function atrWilder(
  candles: Candle[],
  period = PERIOD
): number | null {
  if (candles.length < period + 1) return null;

  const ranges = calculateTrueRanges(candles);

  let atr =
    ranges.slice(1, period + 1).reduce((a, b) => a + b, 0) /
    period;

  for (let i = period + 1; i < ranges.length; i++) {
    atr = (atr * (period - 1) + ranges[i]) / period;
  }

  return atr;
}

function adxWilder(
  candles: Candle[],
  period = PERIOD
): number | null {
  if (candles.length < period * 2 + 1) return null;

  const ranges = calculateTrueRanges(candles);

  const plusDM = Array(candles.length).fill(0);
  const minusDM = Array(candles.length).fill(0);

  for (let i = 1; i < candles.length; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;

    plusDM[i] =
      upMove > downMove && upMove > 0 ? upMove : 0;

    minusDM[i] =
      downMove > upMove && downMove > 0 ? downMove : 0;
  }

  let smoothedTR =
    ranges.slice(1, period + 1).reduce((a, b) => a + b, 0);

  let smoothedPlus =
    plusDM.slice(1, period + 1).reduce((a, b) => a + b, 0);

  let smoothedMinus =
    minusDM.slice(1, period + 1).reduce((a, b) => a + b, 0);

  const dxValues: number[] = [];

  for (let i = period; i < candles.length; i++) {
    if (i > period) {
      smoothedTR =
        smoothedTR - smoothedTR / period + ranges[i];

      smoothedPlus =
        smoothedPlus - smoothedPlus / period + plusDM[i];

      smoothedMinus =
        smoothedMinus - smoothedMinus / period + minusDM[i];
    }

    if (smoothedTR <= 0) {
      dxValues.push(0);
      continue;
    }

    const plusDI = (100 * smoothedPlus) / smoothedTR;
    const minusDI = (100 * smoothedMinus) / smoothedTR;

    const denominator = plusDI + minusDI;

    const dx =
      denominator === 0
        ? 0
        : (100 * Math.abs(plusDI - minusDI)) / denominator;

    dxValues.push(dx);
  }

  if (dxValues.length < period) return null;

  let adx =
    dxValues.slice(0, period).reduce((a, b) => a + b, 0) /
    period;

  for (let i = period; i < dxValues.length; i++) {
    adx = (adx * (period - 1) + dxValues[i]) / period;
  }

  return adx;
}

export function calculateIndicators(
  input: Candle[]
): IndicatorResult {
  if (!Array.isArray(input)) return emptyResult();

  // Never silently discard malformed provider bars: doing so can distort
  // indicator windows and create a plausible-looking but false analysis.
  if (input.some((candle) => !isValidCandle(candle))) {
    return emptyResult();
  }

  const candles = [...input];

  if (candles.length < MIN_CANDLES) {
    return emptyResult();
  }

  // Reject duplicate or out-of-order timestamps instead of silently sorting
  // malformed provider data into an apparently valid indicator series.
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].time <= candles[i - 1].time) {
      return emptyResult();
    }
  }

  const closes = candles.map((c) => c.close);

  const ema20 = emaSeries(closes, 20);
  const ema50 = emaSeries(closes, 50);
  const ema200 = emaSeries(closes, 200);

  const ema12 = emaSeries(closes, 12);
  const ema26 = emaSeries(closes, 26);

  const macdSeries = closes.map((_, i) => {
    const fast = ema12[i];
    const slow = ema26[i];

    if (fast === null || slow === null) return null;

    return fast - slow;
  });

  const validMacd = macdSeries.filter(
    (value): value is number => value !== null
  );

  const signalSeries = emaSeries(validMacd, 9);

  const macd = validMacd.at(-1) ?? null;
  const macdSignal = signalSeries.at(-1) ?? null;

  const atr14 = atrWilder(candles);
  const adx14 = adxWilder(candles);

  const results: IndicatorResult = {
    ema20: ema20.at(-1) ?? null,
    ema50: ema50.at(-1) ?? null,
    ema200: ema200.at(-1) ?? null,
    rsi14: rsiWilder(closes),
    macd,
    macdSignal,
    macdHistogram:
      macd !== null && macdSignal !== null
        ? macd - macdSignal
        : null,
    atr14,
    adx14,
    status: "READY",
  };

  // Do not report READY if a required calculation failed.
  // ATR is the only required numeric indicator for the price-action engine.
  // Legacy EMA/RSI/MACD/ADX values remain optional for compatibility with older UI panels.
  if (typeof results.atr14 !== "number" || !Number.isFinite(results.atr14) || results.atr14 <= 0) {
    return emptyResult();
  }

  return results;
}
