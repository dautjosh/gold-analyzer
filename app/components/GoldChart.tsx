
"use client";

import { useEffect, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  ColorType,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Instrument, Timeframe } from "../page";

type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

type MarketResponse = {
  success: boolean;
  symbol?: string;
  timeframe?: string;
  dataStatus?: string;
  candles?: Candle[];
  error?: string;
  message?: string;
};

type GoldChartProps = {
  timeframe: Timeframe;
  instrument: Instrument;
};

export default function GoldChart({ timeframe, instrument }: GoldChartProps) {
  const chartContainer = useRef<HTMLDivElement>(null);
  const loadCandlesRef = useRef<(() => Promise<void>) | null>(null);

  const [status, setStatus] = useState("Market data not loaded.");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!chartContainer.current) return;

    const chart = createChart(chartContainer.current, {
      width: chartContainer.current.clientWidth,
      height: 390,
      layout: {
        background: { type: ColorType.Solid, color: "#101722" },
        textColor: "#aab4c3",
      },
      grid: {
        vertLines: { color: "#202b3a" },
        horzLines: { color: "#202b3a" },
      },
      rightPriceScale: { borderColor: "#344052" },
      timeScale: {
        borderColor: "#344052",
        timeVisible: true,
        secondsVisible: false,
      },
      crosshair: {
        vertLine: { color: "#c89b3c", width: 1, style: 2 },
        horzLine: { color: "#c89b3c", width: 1, style: 2 },
      },
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#16a879",
      downColor: "#e05260",
      borderUpColor: "#16a879",
      borderDownColor: "#e05260",
      wickUpColor: "#16a879",
      wickDownColor: "#e05260",
    });

    const resizeObserver = new ResizeObserver(() => {
      if (chartContainer.current) {
        chart.applyOptions({
          width: chartContainer.current.clientWidth,
        });
      }
    });

    resizeObserver.observe(chartContainer.current);

    let cancelled = false;
    let inFlight = false;

    async function loadCandles() {
      if (cancelled || inFlight) return;

      inFlight = true;
      setLoading(true);
      setStatus(`Loading ${instrument} ${timeframe} candles...`);

      try {
        const response = await fetch(
          `/api/market/candles?timeframe=${timeframe}&instrument=${encodeURIComponent(instrument)}`,
          { cache: "no-store" }
        );

        const result: MarketResponse = await response.json();

        if (!response.ok || !result.success || !result.candles?.length) {
          throw new Error(
            result.error || result.message || "Market data unavailable."
          );
        }

        if (result.symbol !== instrument) {
          throw new Error(`Instrument mismatch: requested ${instrument}, received ${result.symbol || "unknown"}.`);
        }

        if (result.timeframe !== timeframe) {
          throw new Error(
            `Timeframe mismatch: requested ${timeframe}, received ${result.timeframe || "unknown"}.`
          );
        }

        if (result.dataStatus !== "FRESH") {
          throw new Error("Market feed is stale or unconfirmed. Chart data was not updated.");
        }

        const validCandles = result.candles;
        if (validCandles.some((c) =>
          !Number.isFinite(c.time) ||
          !Number.isFinite(c.open) ||
          !Number.isFinite(c.high) ||
          !Number.isFinite(c.low) ||
          !Number.isFinite(c.close) ||
          c.time <= 0 ||
          c.open <= 0 ||
          c.close <= 0 ||
          c.high < Math.max(c.open, c.close, c.low) ||
          c.low > Math.min(c.open, c.close, c.high)
        )) {
          throw new Error("Provider returned malformed candle data. Chart update rejected.");
        }

        // The server normalizes provider output to chronological order.
        // Preserve that order here so a malformed response cannot be hidden.
        for (let i = 1; i < validCandles.length; i++) {
          if (validCandles[i].time <= validCandles[i - 1].time) {
            throw new Error("Duplicate or out-of-order candle timestamps. Chart update rejected.");
          }
        }

        const orderedCandles = validCandles;
        if (orderedCandles.length === 0) {
          throw new Error("No valid candles received.");
        }

        if (cancelled) return;

        series.setData(
          orderedCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );

        chart.timeScale().fitContent();

        setStatus(
          `MARKET DATA · ${instrument} · ${orderedCandles.length} candles · ${timeframe} · Updated ${new Date().toLocaleTimeString()}`
        );
      } catch (error) {
        if (!cancelled) {
          setStatus(
            error instanceof Error
              ? `DATA UNAVAILABLE · ${error.message}`
              : "Market data update failed."
          );
        }
      } finally {
        inFlight = false;
        if (!cancelled) setLoading(false);
      }
    }

    loadCandlesRef.current = loadCandles;

    return () => {
      cancelled = true;
      loadCandlesRef.current = null;
      resizeObserver.disconnect();
      chart.remove();
    };
  }, [timeframe, instrument]);

  return (
    <section
      style={{
        background: "#101722",
        border: "1px solid #273345",
        borderRadius: 14,
        padding: 16,
        marginBottom: 22,
        color: "#fff",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 16,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 19 }}>{instrument} Live Chart</h2>
          <p style={{ color: "#93a0b2", fontSize: 12, margin: "5px 0 0" }}>
            Twelve Data · Manual refresh only · {timeframe}
          </p>
        </div>

        <button
          onClick={() => void loadCandlesRef.current?.()}
          disabled={loading}
          style={{
            padding: "9px 13px",
            borderRadius: 7,
            border: "1px solid #c89b3c",
            background: "#c89b3c",
            color: "#111",
            fontWeight: 700,
            cursor: loading ? "not-allowed" : "pointer",
            opacity: loading ? 0.6 : 1,
          }}
        >
          {loading ? "Loading..." : "↻ Refresh Chart"}
        </button>
      </div>

      <div
        ref={chartContainer}
        style={{ width: "100%", minHeight: 390 }}
      />

      <p
        style={{
          color: loading ? "#c89b3c" : "#93a0b2",
          fontSize: 12,
          margin: "12px 0 0",
        }}
      >
        {status}
      </p>
    </section>
  );
}
