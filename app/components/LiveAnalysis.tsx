
"use client";

import { useEffect, useState } from "react";
import type { Instrument, Timeframe } from "../page";

import {
  calculateIndicators,
  type Candle,
  type IndicatorResult,
} from "../../lib/indicators";

import {
  analyzeSMC,
  type SMCAnalysis,
} from "../../lib/smc";

import {
  analyzeMarket,
  type MarketIntelligence,
} from "../../lib/market-intelligence";
import { analyzeFibonacci, type FibonacciAnalysis } from "../../lib/fibonacci";
import { analyzeConfluence, type ConfluenceAnalysis } from "../../lib/confluence";
import { buildTradePlan, type TradePlan } from "../../lib/trade-planner";
import type { MultiTimeframeAnalysis } from "../../lib/multi-timeframe";
import { hasFreshCompletedCandle } from "../../lib/market-data";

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

const panel: React.CSSProperties = {
  background: "#151b27",
  border: "1px solid #293346",
  borderRadius: 12,
  padding: 16,
  minWidth: 0,
};

const muted: React.CSSProperties = {
  color: "#929db0",
  fontSize: 12,
};

const gold: React.CSSProperties = {
  color: "#e6b84c",
};

const formatValue = (value: number | null | undefined) =>
  value == null || !Number.isFinite(value)
    ? "Unavailable"
    : value.toFixed(2);

const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  M5: 300,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14400,
  D1: 86400,
};

type LiveAnalysisProps = {
  instrument: Instrument;
  timeframe: Timeframe;
  multiTimeframe: MultiTimeframeAnalysis | null;
};

export default function LiveAnalysis({
  instrument,
  timeframe,
  multiTimeframe,
}: LiveAnalysisProps) {
  const [indicators, setIndicators] =
    useState<IndicatorResult | null>(null);

  const [smc, setSmc] =
    useState<SMCAnalysis | null>(null);

  const [fibonacci, setFibonacci] =
    useState<FibonacciAnalysis | null>(null);

  const [confluence, setConfluence] =
    useState<ConfluenceAnalysis | null>(null);

  const [tradePlan, setTradePlan] =
    useState<TradePlan | null>(null);

  const [intelligence, setIntelligence] =
    useState<MarketIntelligence | null>(null);

  const [market, setMarket] =
    useState<MarketResponse | null>(null);

  const [analyzedTimeframe, setAnalyzedTimeframe] =
    useState<Timeframe | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // A changed timeframe or a new/expired research scan invalidates any prior plan.
    setTradePlan(null);
  }, [multiTimeframe, timeframe, instrument]);

  useEffect(() => {
    // Never leave the previous instrument's calculations visible after switching markets.
    setIndicators(null);
    setSmc(null);
    setFibonacci(null);
    setConfluence(null);
    setTradePlan(null);
    setIntelligence(null);
    setMarket(null);
    setAnalyzedTimeframe(null);
    setError("");
  }, [instrument]);

  async function loadAnalysis() {
    if (loading) return;

    setLoading(true);
    setError("");

    try {
      const requestedTimeframe = timeframe;

      const response = await fetch(
        `/api/market/candles?timeframe=${requestedTimeframe}&instrument=${encodeURIComponent(instrument)}`,
        { cache: "no-store" }
      );

      const data: MarketResponse = await response.json();

      if (
        !response.ok ||
        !data.success ||
        !Array.isArray(data.candles)
      ) {
        throw new Error(
          data.error || data.message || "Market data unavailable."
        );
      }

      if (data.symbol !== instrument) {
        throw new Error(`Instrument mismatch. Requested ${instrument}, received ${data.symbol || "unknown"}.`);
      }

      if (data.timeframe !== requestedTimeframe) {
        throw new Error(
          `Timeframe mismatch. Requested ${requestedTimeframe}, received ${data.timeframe || "unknown"}.`
        );
      }

      if (data.candles.length === 0) {
        throw new Error("No market candles were returned.");
      }

      if (data.dataStatus !== "FRESH") {
        throw new Error(
          "Market feed is not confirmed fresh. Analysis has been stopped."
        );
      }

      const orderedCandles = [...data.candles];
      // Validate the provider's sequence before excluding the still-forming bar.
      // Sorting here could hide duplicate/out-of-order feed defects.
      for (let i = 1; i < orderedCandles.length; i++) {
        if (orderedCandles[i].time <= orderedCandles[i - 1].time) {
          throw new Error("Market data contains duplicate or out-of-order candle timestamps. Analysis has been stopped.");
        }
      }

      const nowSeconds = Math.floor(Date.now() / 1000);
      // Exclude the still-forming candle so indicators, structure and patterns
      // are calculated only from completed market bars.
      const closedCandles = orderedCandles.filter(
        (candle) => candle.time + TIMEFRAME_SECONDS[requestedTimeframe] <= nowSeconds
      );
      const latestCandle = closedCandles.at(-1);

      if (!hasFreshCompletedCandle(orderedCandles, TIMEFRAME_SECONDS[requestedTimeframe], nowSeconds)) {
        throw new Error("The latest completed candle is too old for current analysis. Wait for fresh market data and retry.");
      }

      if (!latestCandle || closedCandles.length < 200) {
        throw new Error(
          "Not enough completed candles are available for reliable analysis. Please retry after the current candle closes."
        );
      }

      const indicatorResult =
        calculateIndicators(closedCandles);

      const smcResult = analyzeSMC(
        closedCandles,
        6 * TIMEFRAME_SECONDS[requestedTimeframe]
      );
      const fibonacciResult = analyzeFibonacci(closedCandles);
      const confluenceResult = analyzeConfluence({
        candles: closedCandles,
        indicators: indicatorResult,
        smc: smcResult,
        fibonacci: fibonacciResult,
        currentTime: nowSeconds,
        timeframe: requestedTimeframe,
      });
      const tradePlanResult = buildTradePlan({
        candles: closedCandles,
        indicators: indicatorResult,
        smc: smcResult,
        fibonacci: fibonacciResult,
        confluence: confluenceResult,
        multiTimeframe,
      });

      if (
        indicatorResult.status !== "READY" ||
        smcResult.status !== "READY"
      ) {
        throw new Error(
          "Insufficient valid candle history for complete analysis."
        );
      }

      const intelligenceResult = analyzeMarket({
        confluence: confluenceResult,
      });

      setMarket(data);
      setIndicators(indicatorResult);
      setSmc(smcResult);
      setFibonacci(fibonacciResult);
      setConfluence(confluenceResult);
      setTradePlan(tradePlanResult);
      setIntelligence(intelligenceResult);
      setAnalyzedTimeframe(requestedTimeframe);
    } catch (err) {
      setMarket(null);
      setIndicators(null);
      setSmc(null);
      setFibonacci(null);
      setConfluence(null);
      setTradePlan(null);
      setIntelligence(null);
      setAnalyzedTimeframe(null);

      setError(
        err instanceof Error
          ? err.message
          : "Unable to retrieve market data."
      );
    } finally {
      setLoading(false);
    }
  }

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

  const latestClosedCandleTime = market?.candles?.filter(
    candle => candle.time + TIMEFRAME_SECONDS[analyzedTimeframe ?? timeframe] <= Math.floor(Date.now() / 1000)
  ).at(-1)?.time;
  const latestStructure = smc?.structure
    .filter(event => latestClosedCandleTime !== undefined &&
      event.time <= latestClosedCandleTime &&
      latestClosedCandleTime - event.time <= TIMEFRAME_SECONDS[analyzedTimeframe ?? timeframe] * 6)
    .slice(-5).reverse() ?? [];
  const historicalStructureCount = Math.max(0, (smc?.structure.length ?? 0) - latestStructure.length);
  const latestGaps = smc?.fairValueGaps.slice(-5).reverse() ?? [];
  const latestSweeps = smc?.liquiditySweeps.slice(-5).reverse() ?? [];
  const latestBlocks = smc?.orderBlocks.slice(-5).reverse() ?? [];

  const feedStatus =
    market?.dataStatus === "FRESH"
      ? "FRESH"
      : market?.dataStatus === "STALE"
        ? "STALE"
        : "UNKNOWN";

  const biasColor =
    intelligence?.bias === "BULLISH"
      ? "#4ade80"
      : intelligence?.bias === "BEARISH"
        ? "#fb7185"
        : "#fbbf24";

  const actionColor =
    intelligence?.action === "BUY_BIAS"
      ? "#4ade80"
      : intelligence?.action === "SELL_BIAS"
        ? "#fb7185"
        : "#fbbf24";

  const timeframeChanged =
    analyzedTimeframe !== null && analyzedTimeframe !== timeframe;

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
            {instrument === "XAU/USD" ? "Gold Market Analysis" : "Bitcoin Market Analysis"}
          </h2>
          <p style={{ ...muted, marginTop: 7 }}>
            {instrument} · Technical, Smart Money and Market Intelligence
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
            cursor: loading ? "not-allowed" : "pointer",
            opacity: loading ? 0.6 : 1,
          }}
        >
          {loading ? "Loading..." : "↻ Load / Refresh Analysis"}
        </button>
      </div>

      <div style={{ ...panel, marginBottom: 20 }}>
        <p style={muted}>SELECTED SHARED TIMEFRAME</p>
        <strong style={{ ...gold, fontSize: 24 }}>{timeframe}</strong>
        <p style={muted}>
          Chart and analysis use the same selected timeframe.
          Changing it does not automatically request new analysis data.
        </p>
      </div>

      {timeframeChanged && (
        <div
          style={{
            ...panel,
            marginBottom: 18,
            borderColor: "#8b6b2d",
          }}
        >
          <strong style={{ color: "#fbbf24" }}>
            TIMEFRAME CHANGED · ANALYSIS NEEDS REFRESH
          </strong>
          <p style={muted}>
            The displayed calculations belong to {analyzedTimeframe}.
            Press Load / Refresh Analysis to calculate {timeframe}.
          </p>
        </div>
      )}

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

      {!market && !loading && (
        <div style={{ ...panel, marginBottom: 20 }}>
          <strong style={gold}>Analysis awaiting market data</strong>
          <p style={muted}>
            Press Load / Refresh Analysis when your market-data
            allowance is available. No analysis request is made
            automatically by this component.
          </p>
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
              <strong>{market.provider || "Unknown"}</strong>
            </div>
            <div style={panel}>
              <p style={muted}>INSTRUMENT</p>
              <strong>{market.symbol || instrument}</strong>
            </div>
            <div style={panel}>
              <p style={muted}>CANDLES</p>
              <strong>{market.candles?.length ?? 0}</strong>
            </div>
            <div style={panel}>
              <p style={muted}>FEED STATUS</p>
              <strong
                style={{
                  color: feedStatus === "FRESH" ? "#4ade80" : "#fbbf24",
                }}
              >
                {feedStatus}
              </strong>
            </div>
          </div>

          <div style={{ ...panel, marginBottom: 24, borderLeft: "3px solid #c89b3c" }}>
            <h3 style={{ marginTop: 0, fontSize: 20 }}>TRADE SETUP · ENTRY / SL / TARGETS</h3>
            <p style={muted}>Research proposal only · no orders are placed. Run the six-timeframe scan, then refresh this analysis. A fresh, fully aligned scan including the M5 trigger is required.</p>
            {!tradePlan || tradePlan.status === "NO_VALID_SETUP" ? (
              <>
                <strong style={{ color: "#fbbf24" }}>NO VALID SETUP</strong>
                <p style={muted}>{tradePlan?.reason ?? "Trade planning is awaiting a completed market analysis."}</p>
              </>
            ) : (
              <>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center" }}>
                  <strong style={{ fontSize: 21, color: tradePlan.direction === "LONG" ? "#4ade80" : "#fb7185" }}>{tradePlan.direction} · {tradePlan.status.replace(/_/g, " ")}</strong>
                  <span style={muted}>Review horizon: {tradePlan.expiryBars} bars · automatic expiry monitoring is not active</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 10, marginTop: 14 }}>
                  <div style={{ ...panel, padding: 12 }}><p style={muted}>ENTRY ZONE</p><strong style={gold}>{formatValue(tradePlan.entryZone?.low)} – {formatValue(tradePlan.entryZone?.high)}</strong><p style={muted}>{tradePlan.entryZone?.source}</p></div>
                  <div style={{ ...panel, padding: 12 }}><p style={muted}>LATEST CLOSED PRICE</p><strong>{formatValue(tradePlan.currentPrice)}</strong><p style={muted}>Distance to zone midpoint: {formatValue(tradePlan.distanceToEntry)}</p></div>
                  <div style={{ ...panel, padding: 12 }}><p style={muted}>STOP LOSS</p><strong style={{ color: "#fb7185" }}>{formatValue(tradePlan.stopLoss)}</strong><p style={muted}>{tradePlan.stopReason}</p></div>
                  <div style={{ ...panel, padding: 12 }}><p style={muted}>TP1 R:R</p><strong>{tradePlan.riskReward?.toFixed(2) ?? "Unavailable"} : 1</strong><p style={muted}>Based on the proposed entry midpoint</p></div>
                </div>
                <div style={{ marginTop: 14 }}>
                  <strong>PROFIT TARGETS</strong>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))", gap: 10, marginTop: 9 }}>
                    {["TP1", "TP2", "TP3"].map((label) => {
                      const target = tradePlan.targets.find((item) => item.label === label);
                      return (
                        <div key={label} style={{ ...panel, padding: 12, borderTop: "2px solid #4ade80" }}>
                          <p style={muted}>{label}</p>
                          <strong style={{ color: "#4ade80", fontSize: 18 }}>{target ? formatValue(target.price) : "—"}</strong>
                          <p style={muted}>{target ? `${target.rewardRisk.toFixed(2)}R` : "Not validated"}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <p style={muted}>{tradePlan.invalidation}</p>
                <p style={muted}>{tradePlan.reason}</p>
              </>
            )}
          </div>


          <div style={{ ...panel, marginBottom: 22, borderLeft: "3px solid #e6b84c" }}>
            <h3 style={{ fontSize: 18, marginTop: 0 }}>Independent Evidence Confluence</h3>
            <p style={muted}>RSI and MACD are grouped as one momentum category. Correlated signals are not counted as separate confirmations.</p>
            {!confluence || confluence.status !== "READY" ? (
              <strong style={{ color: "#fbbf24" }}>WAIT · CONFLUENCE UNAVAILABLE</strong>
            ) : (
              <>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
                  <strong style={{ color: confluence.action === "BUY_BIAS" ? "#4ade80" : confluence.action === "SELL_BIAS" ? "#fb7185" : "#fbbf24", fontSize: 22 }}>{confluence.action}</strong>
                  <span style={muted}>{confluence.confirmedCategories} confirming independent categories · {confluence.strength}</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 8, marginTop: 14 }}>
                  {confluence.categories.map((item) => (
                    <div key={item.name} style={{ ...panel, padding: 11 }}>
                      <strong style={{ color: item.direction === "BULLISH" ? "#4ade80" : item.direction === "BEARISH" ? "#fb7185" : "#fbbf24" }}>{item.name} · {item.direction}</strong>
                      <p style={muted}>{item.detail}</p>
                    </div>
                  ))}
                </div>
                {confluence.warnings.length > 0 && <ul style={{ ...muted, paddingLeft: 18 }}>{confluence.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
                <p style={muted}>{confluence.explanation}</p>
              </>
            )}
          </div>

          <h3 style={{ fontSize: 17, marginBottom: 5 }}>
            Technical Indicators
          </h3>
          <p style={muted}>
            Calculated from actual OHLC candles · {analyzedTimeframe}
          </p>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))",
              gap: 12,
              marginTop: 14,
            }}
          >
            {cards.map((card) => (
              <div
                key={card.name}
                style={{ ...panel, borderTop: "2px solid #bd9238" }}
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

          <div style={{ marginTop: 30 }}>
            <h3 style={{ fontSize: 19, marginBottom: 5 }}>
              Market Intelligence
            </h3>
            <p style={muted}>
              Rule-based interpretation of technical indicators and market structure.
            </p>

            <div
              style={{
                ...panel,
                marginTop: 14,
                borderLeft: "3px solid #e6b84c",
              }}
            >
              {!intelligence || intelligence.status !== "READY" ? (
                <>
                  <strong style={{ color: "#fbbf24" }}>
                    WAIT · ANALYSIS UNAVAILABLE
                  </strong>
                  <p style={muted}>
                    Valid market data and completed calculations are required.
                  </p>
                </>
              ) : (
                <>
                  <p style={muted}>MARKET BIAS</p>
                  <strong style={{ fontSize: 25, color: biasColor }}>
                    {intelligence.bias}
                  </strong>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                      gap: 12,
                      marginTop: 18,
                    }}
                  >
                    <div>
                      <p style={muted}>ASSESSMENT</p>
                      <strong style={{ color: actionColor }}>
                        {intelligence.action}
                      </strong>
                    </div>
                    <div>
                      <p style={muted}>EVIDENCE STRENGTH</p>
                      <strong>{intelligence.strength}</strong>
                    </div>
                  </div>

                  <div style={{ marginTop: 18 }}>
                    <strong style={{ color: "#4ade80" }}>Bullish Evidence</strong>
                    {intelligence.bullishEvidence.length === 0 ? (
                      <p style={muted}>No bullish evidence recorded.</p>
                    ) : (
                      intelligence.bullishEvidence.map((item, index) => (
                        <p key={index} style={muted}>• {item}</p>
                      ))
                    )}
                  </div>

                  <div style={{ marginTop: 18 }}>
                    <strong style={{ color: "#fb7185" }}>Bearish Evidence</strong>
                    {intelligence.bearishEvidence.length === 0 ? (
                      <p style={muted}>No bearish evidence recorded.</p>
                    ) : (
                      intelligence.bearishEvidence.map((item, index) => (
                        <p key={index} style={muted}>• {item}</p>
                      ))
                    )}
                  </div>

                  <div style={{ marginTop: 18 }}>
                    <strong style={{ color: "#fbbf24" }}>Warnings</strong>
                    {intelligence.warnings.length === 0 ? (
                      <p style={muted}>No additional warnings.</p>
                    ) : (
                      intelligence.warnings.map((item, index) => (
                        <p key={index} style={muted}>• {item}</p>
                      ))
                    )}
                  </div>

                  <div
                    style={{
                      marginTop: 18,
                      padding: 12,
                      background: "#101725",
                      borderRadius: 8,
                    }}
                  >
                    <strong>Market Interpretation</strong>
                    <p style={{ ...muted, marginTop: 8 }}>
                      {intelligence.explanation}
                    </p>
                  </div>
                </>
              )}
            </div>

            <p style={{ ...muted, marginTop: 10 }}>
              This is a rule-based market assessment, not a validated AI
              prediction or confirmed trade entry. It does not guarantee
              market direction.
            </p>
          </div>

          <div style={{ marginTop: 30 }}>
            <h3 style={{ fontSize: 19, marginBottom: 5 }}>Fibonacci Research</h3>
            <p style={muted}>Retracement levels measured from confirmed alternating swing pivots · {analyzedTimeframe}</p>
            <div style={{ ...panel, marginTop: 14 }}>
              {fibonacci?.status !== "READY" ? (
                <p style={muted}>Fibonacci levels unavailable until a valid confirmed swing pair is identified.</p>
              ) : (
                <>
                  <strong style={{ color: fibonacci.direction === "BULLISH" ? "#4ade80" : "#fb7185" }}>
                    {fibonacci.direction} IMPULSE
                  </strong>
                  <p style={muted}>Swing range: {formatValue(fibonacci.swingLow)} – {formatValue(fibonacci.swingHigh)}</p>
                  <p style={muted}>Impulse state: {fibonacci.retracementStatus} · Retracement depth: {fibonacci.retracementDepth === null ? "Unavailable" : `${(fibonacci.retracementDepth * 100).toFixed(1)}%`}</p>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 10, marginTop: 12 }}>
                    {fibonacci.levels.map((level) => (
                      <div key={level.label} style={{ ...panel, padding: 12 }}>
                        <p style={muted}>{level.label}</p>
                        <strong style={gold}>{formatValue(level.price)}</strong>
                      </div>
                    ))}
                  </div>
                  <p style={{ ...muted, marginTop: 12 }}>
                    Nearest level: {fibonacci.nearestLevel?.label ?? "Unavailable"} · Distance: {formatValue(fibonacci.distanceToNearest)}
                  </p>
                </>
              )}
              <p style={{ ...muted, marginTop: 10 }}>{fibonacci?.message ?? "Fibonacci analysis has not been calculated."}</p>
            </div>
          </div>

          <div style={{ marginTop: 30 }}>
            <h3 style={{ fontSize: 19, marginBottom: 5 }}>
              Smart Money Concepts
            </h3>
            <p style={muted}>
              Price-action structure calculated from historical candles · {analyzedTimeframe}
            </p>

            <div
              style={{
                ...panel,
                marginTop: 14,
                marginBottom: 14,
                borderLeft: "3px solid #c89b3c",
              }}
            >
              <p style={muted}>DETECTED MARKET STRUCTURE</p>
              <strong
                style={{
                  fontSize: 22,
                  color:
                    smc?.trend === "BULLISH"
                      ? "#4ade80"
                      : smc?.trend === "BEARISH"
                        ? "#fb7185"
                        : "#e6b84c",
                }}
              >
                {smc?.trend ?? "UNKNOWN"}
              </strong>
              <p style={muted}>
                {smc?.status === "READY"
                  ? `${smc.structure.length} structure events detected`
                  : "Insufficient candle history"}
              </p>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                gap: 10,
              }}
            >
              {[
                { label: "BOS / CHoCH", value: smc?.structure.length ?? 0 },
                { label: "Fair Value Gaps", value: smc?.fairValueGaps.length ?? 0 },
                { label: "Order Blocks", value: smc?.orderBlocks.length ?? 0 },
                { label: "Liquidity Sweeps", value: smc?.liquiditySweeps.length ?? 0 },
              ].map((item) => (
                <div key={item.label} style={panel}>
                  <p style={muted}>{item.label}</p>
                  <strong style={{ ...gold, fontSize: 23 }}>
                    {smc?.status === "READY" ? item.value : "—"}
                  </strong>
                </div>
              ))}
            </div>

            <div style={{ marginTop: 18 }}>
              <h4>Recent Structure Events · Last 6 Completed Candles</h4>
              <div style={panel}>
                {latestStructure.length === 0 ? (
                  <p style={muted}>
                    No recent structure breaks detected.
                    {historicalStructureCount > 0 ? ` ${historicalStructureCount} older events are historical context only.` : ""}
                  </p>
                ) : (
                  latestStructure.map((event, index) => (
                    <div
                      key={`${event.time}-${index}`}
                      style={{
                        padding: "11px 0",
                        borderBottom: "1px solid #293346",
                      }}
                    >
                      <strong
                        style={{
                          color: event.direction === "BULLISH" ? "#4ade80" : "#fb7185",
                        }}
                      >
                        {event.direction} {event.type}
                      </strong>
                      <p style={muted}>
                        Level: {formatValue(event.price)} ·{" "}
                        {new Date(event.time * 1000).toLocaleString()}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div style={{ marginTop: 18 }}>
              <h4>Fair Value Gaps</h4>
              <div style={panel}>
                {latestGaps.length === 0 ? (
                  <p style={muted}>No gaps detected.</p>
                ) : (
                  latestGaps.map((gap, index) => (
                    <div
                      key={`${gap.time}-${index}`}
                      style={{
                        padding: "11px 0",
                        borderBottom: "1px solid #293346",
                      }}
                    >
                      <strong
                        style={{
                          color: gap.direction === "BULLISH" ? "#4ade80" : "#fb7185",
                        }}
                      >
                        {gap.direction} FVG
                      </strong>
                      <p style={muted}>
                        Zone: {formatValue(gap.bottom)} – {formatValue(gap.top)}
                      </p>
                      <p style={muted}>
                        Midpoint: {formatValue(gap.midpoint)} ·{" "}
                        {gap.mitigated ? "Mitigated" : "Not mitigated"}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div style={{ marginTop: 18 }}>
              <h4>Order Blocks</h4>
              <div style={panel}>
                {latestBlocks.length === 0 ? (
                  <p style={muted}>No order blocks detected.</p>
                ) : (
                  latestBlocks.map((block, index) => (
                    <div
                      key={`${block.time}-${index}`}
                      style={{
                        padding: "11px 0",
                        borderBottom: "1px solid #293346",
                      }}
                    >
                      <strong
                        style={{
                          color: block.direction === "BULLISH" ? "#4ade80" : "#fb7185",
                        }}
                      >
                        {block.direction} ORDER BLOCK
                      </strong>
                      <p style={muted}>
                        Zone: {formatValue(block.low)} – {formatValue(block.high)}
                      </p>
                      <p style={muted}>
                        {block.mitigated ? "Mitigated" : "Not mitigated"}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div style={{ marginTop: 18 }}>
              <h4>Liquidity Sweeps</h4>
              <div style={panel}>
                {latestSweeps.length === 0 ? (
                  <p style={muted}>No liquidity sweeps detected.</p>
                ) : (
                  latestSweeps.map((sweep, index) => (
                    <div
                      key={`${sweep.time}-${index}`}
                      style={{
                        padding: "11px 0",
                        borderBottom: "1px solid #293346",
                      }}
                    >
                      <strong
                        style={{
                          color: sweep.direction === "BULLISH" ? "#4ade80" : "#fb7185",
                        }}
                      >
                        {sweep.direction} LIQUIDITY SWEEP
                      </strong>
                      <p style={muted}>
                        Level: {formatValue(sweep.level)} · Wick: {formatValue(sweep.wick)}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>

            <p style={{ ...muted, marginTop: 16 }}>
              These are rule-based pattern detections, not proof of institutional
              activity or guaranteed trading setups. They are not independently
              validated trading signals.
            </p>
          </div>

          <div style={{ ...panel, marginTop: 20 }}>
            <p style={muted}>CALCULATION STATUS</p>
            <strong
              style={{
                color:
                  indicators.status === "READY" && smc?.status === "READY"
                    ? "#4ade80"
                    : "#fbbf24",
              }}
            >
              Indicators: {indicators.status} · SMC: {smc?.status ?? "UNKNOWN"}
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

      {loading && (
        <div style={{ ...panel, textAlign: "center", padding: 25 }}>
          <p style={gold}>Retrieving market data...</p>
          <p style={muted}>
            Calculating indicators, market structure and intelligence.
          </p>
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
