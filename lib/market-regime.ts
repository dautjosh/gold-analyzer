export type RegimeCandle = { open: number; high: number; low: number; close: number };
export type MarketRegime = {
  label: "TRENDING_BULLISH" | "TRENDING_BEARISH" | "RANGE" | "HIGH_VOLATILITY" | "TRANSITION" | "UNCLEAR";
  confidence: "LOW" | "MODERATE";
  evidence: string[];
  allowedStrategies: string[];
  blockedReasons: string[];
  summary: string;
};
function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
/** Explainable filter only; it classifies conditions and never predicts or creates entries. */
export function detectMarketRegime(input: {
  candles: RegimeCandle[];
  indicators: { adx14: number; ema20: number; ema50: number; ema200: number; atr14: number };
}): MarketRegime {
  const { candles, indicators } = input;
  const unclear = (reason: string): MarketRegime => ({
    label: "UNCLEAR", confidence: "LOW", evidence: [reason], allowedStrategies: [],
    blockedReasons: ["Insufficient validated evidence; no strategy is authorized."],
    summary: "UNCLEAR — insufficient validated evidence. WAIT.",
  });
  if (!Array.isArray(candles) || candles.length < 60 || !indicators ||
      ![indicators.adx14, indicators.ema20, indicators.ema50, indicators.ema200, indicators.atr14].every(Number.isFinite) ||
      indicators.adx14 < 0 || indicators.atr14 <= 0) return unclear("At least 60 completed candles and finite ADX, EMA and ATR values are required.");
  const sample = candles.slice(-40);
  if (!sample.every(c => [c.open,c.high,c.low,c.close].every(Number.isFinite) &&
      c.low > 0 && c.high >= c.low && c.high >= Math.max(c.open,c.close) && c.low <= Math.min(c.open,c.close))) {
    return unclear("Candle validation failed; regime classification withheld.");
  }
  const ranges = sample.map(c => c.high - c.low);
  const baseline = median(ranges.slice(0, 20));
  const latestRange = ranges[ranges.length - 1];
  const adx = indicators.adx14;
  const spread = Math.abs(indicators.ema20 - indicators.ema50) / indicators.atr14;
  const bullish = indicators.ema20 > indicators.ema50 && indicators.ema50 > indicators.ema200;
  const bearish = indicators.ema20 < indicators.ema50 && indicators.ema50 < indicators.ema200;
  const evidence = [`ADX(14): ${adx.toFixed(1)}.`, `EMA20/EMA50 separation: ${spread.toFixed(2)} ATR.`];
  if (baseline > 0 && latestRange > baseline * 2.2) {
    evidence.push("Latest completed candle range exceeds 2.2 times the preceding 20-bar median.");
    return { label:"HIGH_VOLATILITY", confidence:"MODERATE", evidence,
      allowedStrategies:["WAIT_FOR_VOLATILITY_NORMALIZATION","CONFIRMED_BREAKOUT_RETEST"],
      blockedReasons:["Do not chase the expansion candle.","Wait for stabilization and a completed-candle retest."],
      summary:"HIGH VOLATILITY — stand aside until price stabilizes; reassess only a confirmed retest." };
  }
  if (adx >= 25 && bullish) {
    evidence.push("ADX >= 25 with bullish EMA20/50/200 ordering.");
    return { label:"TRENDING_BULLISH", confidence:"MODERATE", evidence,
      allowedStrategies:["TREND_PULLBACK","BREAKOUT_RETEST"],
      blockedReasons:["Do not chase extended candles; require a pullback or confirmed retest."],
      summary:"TRENDING BULLISH — prioritize confirmed pullbacks; do not chase price." };
  }
  if (adx >= 25 && bearish) {
    evidence.push("ADX >= 25 with bearish EMA20/50/200 ordering.");
    return { label:"TRENDING_BEARISH", confidence:"MODERATE", evidence,
      allowedStrategies:["TREND_PULLBACK","BREAKOUT_RETEST"],
      blockedReasons:["Do not chase extended candles; require a rally/pullback or confirmed retest."],
      summary:"TRENDING BEARISH — prioritize confirmed rallies/pullbacks; do not chase price." };
  }
  if (adx <= 18 && spread <= 0.5) {
    evidence.push("ADX <= 18 with EMA20/50 compressed within 0.5 ATR.");
    return { label:"RANGE", confidence:"MODERATE", evidence,
      allowedStrategies:["RANGE_BOUNDARY_REVERSAL","LIQUIDITY_SWEEP_REVERSAL"],
      blockedReasons:["Avoid the middle of the range.","Require a boundary reaction or confirmed sweep plus structure shift."],
      summary:"RANGE — consider confirmed range-boundary reactions; avoid the middle." };
  }
  evidence.push("Trend strength and EMA structure do not meet a defined regime threshold.");
  return { label:"TRANSITION", confidence:"LOW", evidence,
    allowedStrategies:["WAIT_FOR_CONFIRMATION"],
    blockedReasons:["No directional strategy is authorized while regime evidence is mixed."],
    summary:"TRANSITION — wait for the market to establish a measurable condition." };
}
