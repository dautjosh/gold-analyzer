export function parseProviderDate(value: string): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;

  const raw = value.trim();
  const normalized = raw.includes("T")
    ? raw
    : raw.includes(" ")
      ? raw.replace(" ", "T")
      : `${raw}T00:00:00`;

  // Twelve Data is requested in UTC. Preserve an explicit timezone if
  // the provider includes one; otherwise interpret its timestamp as UTC.
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized);
  const timestamp = Date.parse(hasTimezone ? normalized : `${normalized}Z`);

  return Number.isFinite(timestamp) ? timestamp : null;
}


/**
 * A provider can report a fresh forming bar while its latest completed bar
 * is already too old for current analysis. Fail closed when that completed
 * bar is more than two timeframe intervals old.
 */
export function hasFreshCompletedCandle(
  candles: Array<{ time: number }>,
  intervalSeconds: number,
  nowSeconds: number,
  maximumAgeIntervals = 2,
): boolean {
  if (!Array.isArray(candles) || candles.length === 0 ||
      !Number.isFinite(intervalSeconds) || intervalSeconds <= 0 ||
      !Number.isFinite(nowSeconds) ||
      !Number.isFinite(maximumAgeIntervals) || maximumAgeIntervals < 0) {
    return false;
  }

  const latestCompleted = candles
    .filter(candle => Number.isFinite(candle.time) && candle.time + intervalSeconds <= nowSeconds)
    .at(-1);
  if (!latestCompleted) return false;

  const ageSinceClose = nowSeconds - (latestCompleted.time + intervalSeconds);
  return ageSinceClose >= 0 && ageSinceClose <= intervalSeconds * maximumAgeIntervals;
}
