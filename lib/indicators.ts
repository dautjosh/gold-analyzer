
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

function emaSeries(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = Array(values.length).fill(null);

  if (values.length < period) return result;

  const multiplier = 2 / (period + 1);
  let previous = values
    .slice(0, period)
    .reduce((sum, value) => sum + value, 0) / period;

  result[period - 1] = previous;

  for (let i = period; i < values.length; i++) {
    previous =
      values[i] * multiplier +
      previous * (1 - multiplier);

    result[i] = previous;
  }

  return result;
}

function rsiWilder(values: number[], period = 14): number | null {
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
      (averageGain * (period - 1) + Math.max(change, 0)) / period;

    averageLoss =
      (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
  }

  if (averageLoss === 0) {
    return averageGain === 0 ? 50 : 100;
  }

  const rs = averageGain / averageLoss;
  return 100 - 100 / (1 + rs);
}

function trueRanges(candles: Candle[]): number[] {
  return candles.map((c, i) => {
    if (i === 0) return c.high - c.low;

    const previousClose = candles[i - 1].close;

    return Math.max(
      c.high - c.low,
      Math.abs(c.high - previousClose),
      Math.abs(c.low - previousClose)
    );
  });
}

function atrWilder(
  candles: Candle[],
  period = 14
): number | null {
  if (candles.length < period + 1) return null;

  const ranges = trueRanges(candles);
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
  period = 14
): number | null {
  if (candles.length < period * 2 + 1) return null;

  const plusDM: number[] = [];
  const minusDM: number[] = [];
  const ranges = trueRanges(candles);

  for (let i = 1; i < candles.length; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;

    plusDM.push(
      upMove > downMove && upMove > 0 ? upMove : 0
    );

    minusDM.push(
      downMove > upMove && downMove > 0 ? downMove : 0
    );
  }

  let tr = ranges.slice(1, period + 1).reduce((a, b) => a + b, 0);
  let plus = plusDM.slice(0, period).reduce((a, b) => a + b, 0);
  let minus = minusDM.slice(0, period).reduce((a, b) => a + b, 0);

  const dxValues: number[] = [];

  for (let i = period; i < plusDM.length; i++) {
    if (i > period) {
      tr = tr - tr / period + ranges[i + 1];
      plus = plus - plus / period + plusDM[i];
      minus = minus - minus / period + minusDM[i];
    }

    if (tr <= 0) continue;

    const plusDI = (100 * plus) / tr;
    const minusDI = (100 * minus) / tr;
    const denominator = plusDI + minusDI;

    dxValues.push(
      denominator === 0
        ? 0
        : (100 * Math.abs(plusDI - minusDI)) / denominator
    );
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
  const candles = [...input]
    .filter(isValidCandle)
    .sort((a, b) => a.time - b.time);

  const closes = candles.map((c) => c.close);

  if (closes.length < 200) {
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

  const ema20Series = emaSeries(closes, 20);
  const ema50Series = emaSeries(closes, 50);
  const ema200Series = emaSeries(closes, 200);

  const ema12 = emaSeries(closes, 12);
  const ema26 = emaSeries(closes, 26);

  const macdSeries = closes.map((_, i) => {
    if (ema12[i] === null || ema26[i] === null) return null;
    return ema12[i]! - ema26[i]!;
  });

  const validMacd = macdSeries.filter(
    (value): value is number => value !== null
  );

  const signalSeries = emaSeries(validMacd, 9);
  const macd = validMacd.at(-1) ?? null;
  const macdSignal = signalSeries.at(-1) ?? null;

  return {
    ema20: ema20Series.at(-1) ?? null,
    ema50: ema50Series.at(-1) ?? null,
    ema200: ema200Series.at(-1) ?? null,
    rsi14: rsiWilder(closes),
    macd,
    macdSignal,
    macdHistogram:
      macd !== null && macdSignal !== null
        ? macd - macdSignal
        : null,
    atr14: atrWilder(candles),
    adx14: adxWilder(candles),
    status: "READY",
  };
}
