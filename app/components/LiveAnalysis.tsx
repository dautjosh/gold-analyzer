"use client";
import "./live-analysis.css";

import { useCallback, useEffect, useState } from "react";
import {
  calculateIndicators,
  type Candle,
  type IndicatorResult,
} from "../../lib/indicators";

type Timeframe = "M5" | "M15" | "M30" | "H1" | "H4" | "D1";

type MarketResponse = {
  success: boolean;
  symbol?: string;
  provider?: string;
  timeframe?: string;
  dataStatus?: string;
  retrievedAt?: string;
  candles?: Candle[];
  error?: string;
  message?: string;
};

export default function LiveAnalysis() {
  const [timeframe, setTimeframe] = useState<Timeframe>("M15");
  const [indicators, setIndicators] = useState<IndicatorResult | null>(null);
  const [market, setMarket] = useState<MarketResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadAnalysis = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/market/candles?timeframe=${timeframe}`,
        { cache: "no-store" }
      );

      const data: MarketResponse = await response.json();

      if (!response.ok || !data.success || !Array.isArray(data.candles)) {
        throw new Error(data.error || data.message || "Market data unavailable.");
      }

      const candles = data.candles;

      if (candles.length === 0) {
        throw new Error("The provider returned no candles.");
      }

      const result = calculateIndicators(candles);

      setMarket(data);
      setIndicators(result);
    } catch (err) {
      setIndicators(null);
      setMarket(null);
      setError(
        err instanceof Error ? err.message : "Unable to load market analysis."
      );
    } finally {
      setLoading(false);
    }
  }, [timeframe]);

  useEffect(() => {
    void loadAnalysis();
  }, [loadAnalysis]);

  function display(value: number | null): string {
    return value === null || !Number.isFinite(value)
      ? "Unavailable"
      : value.toFixed(2);
  }

  const readings = [
    { label: "EMA 20", value: indicators?.ema20 ?? null },
    { label: "EMA 50", value: indicators?.ema50 ?? null },
    { label: "EMA 200", value: indicators?.ema200 ?? null },
    { label: "RSI 14", value: indicators?.rsi14 ?? null },
    { label: "MACD", value: indicators?.macd ?? null },
    { label: "MACD Signal", value: indicators?.macdSignal ?? null },
    { label: "MACD Histogram", value: indicators?.macdHistogram ?? null },
    { label: "ATR 14", value: indicators?.atr14 ?? null },
    { label: "ADX 14", value: indicators?.adx14 ?? null },
  ];

  return (
    <section className="w-full space-y-5 rounded-xl border border-white/10 bg-[#111318] p-4 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Live Gold Analysis</h2>
          <p className="text-sm text-gray-400">XAU/USD · Twelve Data</p>
        </div>

        <button
          onClick={() => void loadAnalysis()}
          disabled={loading}
          className="rounded-lg bg-yellow-500 px-4 py-2 text-sm font-semibold text-black disabled:opacity-50"
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(["M5", "M15", "M30", "H1", "H4", "D1"] as Timeframe[]).map((tf) => (
          <button
            key={tf}
            onClick={() => setTimeframe(tf)}
            className={`rounded-lg px-3 py-2 text-sm ${
              timeframe === tf
                ? "bg-yellow-500 text-black"
                : "bg-white/10 text-gray-300"
            }`}
          >
            {tf}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {market && indicators && (
        <>
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-lg bg-white/5 p-3">
              <p className="text-gray-400">Data provider</p>
              <p className="mt-1 font-semibold">{market.provider}</p>
            </div>

            <div className="rounded-lg bg-white/5 p-3">
              <p className="text-gray-400">Candles received</p>
              <p className="mt-1 font-semibold">{market.candles?.length}</p>
            </div>

            <div className="rounded-lg bg-white/5 p-3">
              <p className="text-gray-400">Feed status</p>
              <p className="mt-1 font-semibold">
                {market.dataStatus ?? "Not supplied"}
              </p>
            </div>
          </div>

          <div>
            <h3 className="mb-3 font-semibold">Technical Indicators</h3>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {readings.map((reading) => (
                <div
                  key={reading.label}
                  className="rounded-lg border border-white/10 bg-white/[0.03] p-3"
                >
                  <p className="text-xs text-gray-400">{reading.label}</p>
                  <p className="mt-2 break-all text-lg font-semibold">
                    {display(reading.value)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <p className="text-xs text-gray-400">
            Calculation status: {indicators.status}
          </p>

          <p className="text-xs text-gray-500">
            Retrieved:{" "}
            {market.retrievedAt
              ? new Date(market.retrievedAt).toLocaleString()
              : "Not supplied"}
          </p>
        </>
      )}

      {!market && loading && (
        <p className="text-sm text-gray-400">
          Retrieving live market candles...
        </p>
      )}
    </section>
  );
}
