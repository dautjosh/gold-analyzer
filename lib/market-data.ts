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
