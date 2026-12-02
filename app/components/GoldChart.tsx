
"use client";

import { useEffect, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  ColorType,
  type UTCTimestamp,
} from "lightweight-charts";

type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

type MarketResponse = {
  success: boolean;
  candles?: Candle[];
  error?: string;
};

const timeframes = ["M5", "M15", "M30", "H1", "H4", "D1"];

export default function GoldChart() {
  const chartContainer = useRef<HTMLDivElement>(null);
  const [timeframe, setTimeframe] = useState("M15");
  const [status, setStatus] = useState("Connecting to market data...");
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
    let hasLoaded = false;

    async function loadCandles() {
      if (cancelled || inFlight) return;

      inFlight = true;

      if (!hasLoaded) {
        setLoading(true);
        setStatus("Loading real market candles...");
      }

      try {
        const response = await fetch(
          `/api/market/candles?timeframe=${timeframe}`,
          { cache: "no-store" }
        );

        const result: MarketResponse = await response.json();

        if (!response.ok || !result.success || !result.candles?.length) {
          throw new Error(result.error || "Market data unavailable.");
        }

        const validCandles = result.candles.filter(
          (c) =>
            Number.isFinite(c.time) &&
            Number.isFinite(c.open) &&
            Number.isFinite(c.high) &&
            Number.isFinite(c.low) &&
            Number.isFinite(c.close) &&
            c.high >= Math.max(c.open, c.close, c.low) &&
            c.low <= Math.min(c.open, c.close, c.high)
        );

        if (validCandles.length === 0) {
          throw new Error("No valid candles received.");
        }

        if (cancelled) return;

        series.setData(
          validCandles.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          }))
        );

        hasLoaded = true;

        setStatus(
          `LIVE DATA · ${validCandles.length} candles · ${timeframe} · Updated ${new Date().toLocaleTimeString()}`
        );
      } catch (error) {
        if (!cancelled) {
          setStatus(
            error instanceof Error
              ? `DATA UPDATE FAILED · ${error.message}`
              : "Market data update failed."
          );
        }
      } finally {
        inFlight = false;
        if (!cancelled) setLoading(false);
      }
    }

    loadCandles();

    const refreshTimer = window.setInterval(loadCandles, 30000);

    return () => {
      cancelled = true;
      window.clearInterval(refreshTimer);
      resizeObserver.disconnect();
      chart.remove();
    };
  }, [timeframe]);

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
          <h2 style={{ margin: 0, fontSize: 19 }}>XAU/USD Live Chart</h2>
          <p style={{ color: "#93a0b2", fontSize: 12, margin: "5px 0 0" }}>
            Twelve Data · Automatic refresh every 30 seconds
          </p>
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {timeframes.map((item) => (
            <button
              key={item}
              onClick={() => setTimeframe(item)}
              style={{
                padding: "8px 11px",
                borderRadius: 7,
                border: "1px solid #344052",
                background: timeframe === item ? "#c89b3c" : "#1a2533",
                color: timeframe === item ? "#111" : "#d5dce5",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {item}
            </button>
          ))}
        </div>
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
