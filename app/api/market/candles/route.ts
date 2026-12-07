
import { NextRequest, NextResponse } from "next/server";
import { parseProviderDate } from "../../../../lib/market-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const API_URL = "https://api.twelvedata.com/time_series";
const SYMBOLS = ["XAU/USD", "BTC/USD"] as const;
type Instrument = (typeof SYMBOLS)[number];
const MAX_OUTPUT_SIZE = 500;

const INTERVALS = {
  M5: { api: "5min", seconds: 300 },
  M15: { api: "15min", seconds: 900 },
  M30: { api: "30min", seconds: 1800 },
  H1: { api: "1h", seconds: 3600 },
  H4: { api: "4h", seconds: 14400 },
  D1: { api: "1day", seconds: 86400 },
} as const;

type Timeframe = keyof typeof INTERVALS;

interface ProviderCandle {
  datetime: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume?: string;
}

interface ProviderResponse {
  meta?: {
    symbol?: string;
    interval?: string;
    currency_base?: string;
    currency_quote?: string;
  };
  values?: ProviderCandle[];
  status?: string;
  code?: number;
  message?: string;
}

function errorResponse(
  message: string,
  status: number
) {
  return NextResponse.json(
    {
      success: false,
      error: message,
      provider: "Twelve Data",
      timestamp: new Date().toISOString(),
    },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}

function parseDate(value: string): number | null { return parseProviderDate(value); }

function validNumber(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
}

export async function GET(request: NextRequest) {
  try {
    const apiKey = process.env.TWELVE_DATA_API_KEY;

    if (!apiKey) {
      return errorResponse(
        "Market data configuration is missing.",
        503
      );
    }

    const requestedInstrument = request.nextUrl.searchParams.get("instrument") || "XAU/USD";
    if (!SYMBOLS.includes(requestedInstrument as Instrument)) {
      return errorResponse("Unsupported instrument. Use XAU/USD or BTC/USD.", 400);
    }
    const symbol = requestedInstrument as Instrument;

    const requestedTimeframe =
      request.nextUrl.searchParams.get("timeframe") || "M15";

    if (
      !Object.prototype.hasOwnProperty.call(
        INTERVALS,
        requestedTimeframe
      )
    ) {
      return errorResponse(
        "Unsupported timeframe. Use M5, M15, M30, H1, H4 or D1.",
        400
      );
    }

    const timeframe = requestedTimeframe as Timeframe;
    const interval = INTERVALS[timeframe];

    const url = new URL(API_URL);

    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", interval.api);
    url.searchParams.set("outputsize", String(MAX_OUTPUT_SIZE));
    url.searchParams.set("timezone", "UTC");
    url.searchParams.set("format", "JSON");

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `apikey ${apiKey}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    // Twelve Data may return structured JSON errors with either
    // successful or unsuccessful HTTP status codes. Always inspect the
    // response body before deciding why the request failed.
    let data: ProviderResponse;
    try {
      data = await response.json() as ProviderResponse;
    } catch {
      return errorResponse(
        `Twelve Data returned an unreadable response (HTTP ${response.status}).`,
        502
      );
    }

    if (!response.ok || data.status === "error" || !data.values) {
      const providerCode = data.code ?? response.status;
      const providerMessage = data.message ?? "";

      if (providerCode === 401) {
        return errorResponse(
          "Twelve Data rejected the API key (401). Check that the saved key is current and has no extra spaces.",
          502
        );
      }

      if (providerCode === 403) {
        return errorResponse(
          "Twelve Data denied access to the requested instrument (403). Check whether your subscription permits this instrument and interval.",
          502
        );
      }

      if (providerCode === 429) {
        return errorResponse(
          "Twelve Data API limit reached (429). Wait for the quota window to reset before retrying.",
          429
        );
      }

      if (providerCode === 400) {
        return errorResponse(
          `Twelve Data rejected the request (400): ${providerMessage || "Invalid request parameters."}`,
          400
        );
      }

      if (providerCode >= 500) {
        return errorResponse(
          "Twelve Data is experiencing a server-side problem. Please retry later.",
          502
        );
      }

      return errorResponse(
        `Twelve Data request failed (HTTP ${response.status}, code ${providerCode}). ${providerMessage}`.trim(),
        502
      );
    }

    if (
      data.meta?.symbol &&
      data.meta.symbol.toUpperCase() !== symbol
    ) {
      return errorResponse(
        "The provider returned an unexpected instrument.",
        502
      );
    }

    if (data.values.length < 2) {
      return errorResponse(
        "Insufficient historical candles for analysis.",
        503
      );
    }

    const candles = [];

    for (const item of data.values) {
      const time = parseDate(item.datetime);

      const open = validNumber(item.open);
      const high = validNumber(item.high);
      const low = validNumber(item.low);
      const close = validNumber(item.close);

      if (
        time === null ||
        open === null ||
        high === null ||
        low === null ||
        close === null ||
        time > Date.now() + 60000 ||
        Math.min(open, high, low, close) <= 0 ||
        high < Math.max(open, close, low) ||
        low > Math.min(open, close, high)
      ) {
        return errorResponse(
          "Invalid or inconsistent OHLC data received.",
          502
        );
      }

      const volume = validNumber(item.volume);

      candles.push({
        time: Math.floor(time / 1000),
        open,
        high,
        low,
        close,
        volume:
          volume !== null && volume >= 0
            ? volume
            : null,
      });
    }

    candles.sort((a, b) => a.time - b.time);

    for (let i = 1; i < candles.length; i++) {
      if (candles[i].time <= candles[i - 1].time) {
        return errorResponse(
          "Duplicate or out-of-order candle timestamps detected.",
          502
        );
      }
    }

    const latest = candles[candles.length - 1];

    const retrievedAt = new Date();
    const ageSeconds = Math.max(
      0,
      Math.floor(retrievedAt.getTime() / 1000) - latest.time
    );

    // Daily candles may legitimately pause over weekends and market holidays.
    // Keep intraday freshness strict; permit up to four daily intervals for D1.
    const freshnessIntervals = timeframe === "D1" ? 4 : 3;
    const isFresh = ageSeconds <= interval.seconds * freshnessIntervals;

    return NextResponse.json(
      {
        success: true,
        provider: "Twelve Data",
        symbol,
        timeframe,
        interval: interval.api,
        currency: "USD",
        retrievedAt: retrievedAt.toISOString(),
        latestCandleAt: new Date(
          latest.time * 1000
        ).toISOString(),
        latestCandleAgeSeconds: ageSeconds,
        dataStatus: isFresh ? "FRESH" : "STALE",
        candleCount: candles.length,
        volumeType: "PROVIDER_REPORTED_VOLUME",
        volumeAvailability: candles.some(
          (candle) => candle.volume !== null
        ),
        candles,
      },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "";

    if (message.includes("Timeout")) {
      return errorResponse(
        "Market data request timed out. Please retry.",
        504
      );
    }

    return errorResponse(
      "Unable to retrieve market data. Please try again.",
      502
    );
  }
        }
