
"use client";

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

const timeframes: Timeframe[] = ["M5", "M15", "M30", "H1", "H4", "D1"];

const panel: React.CSSProperties = {
  background: "#151b27",
  border: "1px solid #293346",
  borderRadius: 12,
  padding: 16,
};

const muted: React.CSSProperties = {
  color: "#929db0",
  fontSize: 12,
};

const gold: React.CSSProperties = {
  color: "#e6b84c",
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

      if (data.candles.length === 0) {
        throw new Error("No market candles were returned.");
      }

      const result = calculateIndicators(data.candles);

      setMarket(data);
      setIndicators(result);
    } catch (err) {
      setMarket(null);
      setIndicators(null);
      setError(
        err instanceof Error ? err.message : "Unable to retrieve market data."
      );
    } finally {
      setLoading(false);
    }
  }, [timeframe]);

  useEffect(() => {
    void loadAnalysis();
  }, [loadAnalysis]);

  const formatValue = (value: number | null | undefined) => {
    if (value == null || !Number.isFinite(value)) return "Unavailable";
    return value.toFixed(2);
  };

  const cards = [
    { name: "EMA 20", value: indicators?.ema20 },
    { name: "EMA 50", value: indicators?.ema50 },
    { name: "EMA 200", value: indicators?.ema200 },
    { name: "RSI 14", value: indicators?.rsi14 },
    { name: "MACD", value: indicators?.macd },
    { name: "MACD SIGNAL", value: indicators?.macdSignal },
    { name: "MACD HISTOGRAM", value: indicators?.macdHistogram },
    { name: "ATR 14", value: indicators?.atr14 },
    { name: "ADX 14", value: indicators?.adx14 },
  ];

  const feedStatus =
    market?.dataStatus === "FRESH"
      ? "FRESH"
      : market?.dataStatus === "STALE"
        ? "STALE"
        : "UNKNOWN";

  return (
    <main
      style={{
        width: "100%",
        padding: 16,
        boxSizing: "border-box",
        color: "#f3f4f6",
        background: "#0b1019",
        border: "1px solid #273247",
        borderRadius: 16,
        fontFamily: "Arial, sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 22,
        }}
      >
        <div>
          <h2 style={{ fontSize: 22, margin: 0 }}>
            Gold Market Analysis
          </h2>
          <p style={{ ...muted, marginTop: 7 }}>
            XAU/USD · Live technical intelligence
          </p>
        </div>

        <button
          onClick={() => void loadAnalysis()}
          disabled={loading}
          style={{
            padding: "11px 18px",
            border: 0,
            borderRadius: 8,
            background: "#e6b84c",
            color: "#171717",
            fontWeight: 700,
            cursor: "pointer",
            opacity: loading ? 0.6 : 1,
          }}
        >
          {loading ? "Updating..." : "↻ Refresh"}
        </button>
      </div>

      <div style={{ marginBottom: 22 }}>
        <p style={{ ...muted, marginBottom: 10 }}>SELECT TIMEFRAME</p>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {timeframes.map((tf) => (
            <button
              key={tf}
              onClick={() => setTimeframe(tf)}
              style={{
                padding: "10px 15px",
                borderRadius: 8,
                border: timeframe === tf
                  ? "1px solid #e6b84c"
                  : "1px solid #354157",
                background: timeframe === tf ? "#e6b84c" : "#182131",
                color: timeframe === tf ? "#151515" : "#d1d5db",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {tf}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div
          style={{
            padding: 14,
            marginBottom: 18,
            borderRadius: 9,
            background: "#351d25",
            border: "1px solid #8b3947",
            color: "#ffb4bd",
          }}
        >
          {error}
        </div>
      )}

      {market && indicators && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
              gap: 10,
              marginBottom: 22,
            }}
          >
            <div style={panel}>
              <p style={muted}>DATA PROVIDER</p>
              <strong>{market.provider || "Twelve Data"}</strong>
            </div>

            <div style={panel}>
              <p style={muted}>INSTRUMENT</p>
              <strong>{market.symbol || "XAU/USD"}</strong>
            </div>

            <div style={panel}>
              <p style={muted}>CANDLES</p>
              <strong>{market.candles?.length ?? 0}</strong>
            </div>

            <div style={panel}>
              <p style={muted}>FEED STATUS</p>
              <strong
                style={{
                  color: feedStatus === "FRESH"
                    ? "#4ade80"
                    : feedStatus === "STALE"
                      ? "#fbbf24"
                      : "#a1a1aa",
                }}
              >
                {feedStatus}
              </strong>
            </div>
          </div>

          <div style={{ marginBottom: 14 }}>
            <h3 style={{ fontSize: 17, marginBottom: 5 }}>
              Technical Indicators
            </h3>
            <p style={muted}>
              Calculated from actual OHLC market candles · {timeframe}
            </p>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))",
              gap: 12,
            }}
          >
            {cards.map((card) => (
              <div
                key={card.name}
                style={{
                  ...panel,
                  minWidth: 0,
                  borderTop: "2px solid #bd9238",
                }}
              >
                <p style={muted}>{card.name}</p>
                <div
                  style={{
                    ...gold,
                    fontSize: 21,
                    fontWeight: 700,
                    marginTop: 12,
                    overflowWrap: "anywhere",
                  }}
                >
                  {formatValue(card.value)}
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              ...panel,
              marginTop: 18,
            }}
          >
            <p style={muted}>CALCULATION STATUS</p>
            <strong
              style={{
                color: indicators.status === "READY"
                  ? "#4ade80"
                  : "#fbbf24",
              }}
            >
              {indicators.status}
            </strong>

            <p style={{ ...muted, marginTop: 12 }}>
              Retrieved:{" "}
              {market.retrievedAt
                ? new Date(market.retrievedAt).toLocaleString()
                : "Not supplied"}
            </p>
          </div>
        </>
      )}

      {!market && loading && (
        <div style={{ ...panel, textAlign: "center", padding: 30 }}>
          <p style={gold}>Retrieving live gold market data...</p>
          <p style={muted}>Calculating technical indicators.</p>
        </div>
      )}

      <div
        style={{
          marginTop: 22,
          paddingTop: 14,
          borderTop: "1px solid #293346",
          ...muted,
          textAlign: "center",
        }}
      >
        GOLD AI ANALYZER · ANALYSIS ONLY · NO AUTOMATED EXECUTION
      </div>
    </main>
  );
}
