"use client";

import { useRef, useState } from "react";
import type { Instrument } from "../page";
import { calculateIndicators, type Candle } from "../../lib/indicators";
import { analyzeSMC } from "../../lib/smc";
import { analyzeMarket } from "../../lib/market-intelligence";
import { analyzeFibonacci } from "../../lib/fibonacci";
import { analyzeConfluence } from "../../lib/confluence";
import { hasFreshCompletedCandle } from "../../lib/market-data";
import {
  analyzeMultiTimeframe,
  type MultiTimeframeAnalysis,
  type ResearchTimeframe,
  type TimeframeResearch,
} from "../../lib/multi-timeframe";

type MarketResponse = { success: boolean; symbol?: string; timeframe?: string; dataStatus?: string; candles?: Candle[]; error?: string; message?: string; };
const TIMEFRAMES: ResearchTimeframe[] = ["W1", "D1", "H4", "H1", "M30", "M15", "M5"];
const SECONDS: Record<ResearchTimeframe, number> = {
  W1: 604800, D1: 86400, H4: 14400, H1: 3600, M30: 1800, M15: 900, M5: 300,
};
const CACHE_MS = 60_000;
const panel: React.CSSProperties = { background: "#151b27", border: "1px solid #293346", borderRadius: 12, padding: 14, minWidth: 0 };
const muted: React.CSSProperties = { color: "#929db0", fontSize: 12 };
function directionColor(direction: string) {
  return direction === "BULLISH" ? "#4ade80" : direction === "BEARISH" ? "#fb7185" : "#fbbf24";
}

async function researchTimeframe(timeframe: ResearchTimeframe, instrument: Instrument): Promise<TimeframeResearch> {
  const response = await fetch(`/api/market/candles?timeframe=${timeframe}&instrument=${encodeURIComponent(instrument)}`, { cache: "no-store" });
  const data = await response.json() as MarketResponse;
  if (!response.ok || !data.success || !Array.isArray(data.candles)) throw new Error(data.error || data.message || `${timeframe}: market data unavailable.`);
  if (data.symbol !== instrument) throw new Error(`${timeframe}: requested ${instrument}, provider returned ${data.symbol || "unknown"}.`);
  if (data.timeframe !== timeframe) throw new Error(`${timeframe}: provider returned a different timeframe.`);
  if (data.dataStatus !== "FRESH") throw new Error(`${timeframe}: feed is not confirmed fresh.`);

  const now = Math.floor(Date.now() / 1000);
  const candles = data.candles.filter(candle => candle.time + SECONDS[timeframe] <= now);
  const maxCompletedBarAgeIntervals = timeframe === "W1" ? 2 : timeframe === "D1" ? 4 : 2;
  if (!hasFreshCompletedCandle(data.candles, SECONDS[timeframe], now, maxCompletedBarAgeIntervals)) {
    throw new Error(`${timeframe}: latest completed candle is too old for current research (allowed age: ${maxCompletedBarAgeIntervals} intervals).`);
  }
  if (candles.length < 200) throw new Error(`${timeframe}: fewer than 200 completed candles are available.`);
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].time <= candles[i - 1].time) throw new Error(`${timeframe}: duplicate or out-of-order candle timestamps.`);
  }
  const indicators = calculateIndicators(candles);
  const smc = analyzeSMC(candles);
  if (indicators.status !== "READY" || smc.status !== "READY") throw new Error(`${timeframe}: indicator or structure calculations are incomplete.`);
  const fibonacci = analyzeFibonacci(candles);
  const confluence = analyzeConfluence({ candles, indicators, smc, fibonacci, currentTime: now, timeframe });
  const intelligence = analyzeMarket({ confluence });
  return { timeframe, intelligence, confluence };
}

type MultiTimeframeResearchProps = { instrument: Instrument; onAnalysis: (analysis: MultiTimeframeAnalysis | null) => void; };
export default function MultiTimeframeResearch({ instrument, onAnalysis }: MultiTimeframeResearchProps) {
  const [analysis, setAnalysis] = useState<MultiTimeframeAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const cache = useRef<{ at: number; result: TimeframeResearch[] } | null>(null);

  async function runResearch() {
    if (loading) return;
    setLoading(true); setError(""); onAnalysis(null);
    setProgress("Preparing seven-timeframe top-down research...");
    try {
      let results: TimeframeResearch[];
      if (cache.current && Date.now() - cache.current.at < CACHE_MS) {
        results = cache.current.result;
        setProgress("Using the recent in-session market snapshot.");
      } else {
        results = [];
        const failures: string[] = [];
        for (const timeframe of TIMEFRAMES) {
          setProgress(`Researching ${timeframe} (${results.length + failures.length + 1}/7)...`);
          try { results.push(await researchTimeframe(timeframe, instrument)); }
          catch (err) {
            const message = err instanceof Error ? err.message : `${timeframe}: unavailable.`;
            failures.push(message);
            if (message.includes("Market data configuration is missing")) {
              failures.splice(0, failures.length, "Preview deployment is missing TWELVE_DATA_API_KEY. Add it to the Vercel Preview environment and redeploy.");
              break;
            }
          }
        }
        cache.current = failures.length === 0 ? { at: Date.now(), result: results } : null;
        if (failures.length) setError(failures.join(" "));
      }
      const nextAnalysis = analyzeMultiTimeframe(results);
      setAnalysis(nextAnalysis); onAnalysis(nextAnalysis);
    } finally { setLoading(false); setProgress(""); }
  }

  const decision = analysis?.decision ?? "WAIT";
  const decisionColor = decision === "BUY_BIAS" ? "#4ade80" : decision === "SELL_BIAS" ? "#fb7185" : "#fbbf24";
  return (
    <section style={{ marginTop: 22, padding: 16, color: "#f3f4f6", background: "#0b1019", border: "1px solid #273247", borderRadius: 16, fontFamily: "Arial, sans-serif" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 19 }}>{instrument} · Multi-Timeframe Research</h2>
          <p style={muted}>W1/D1 directional anchor · H4/H1 context · M30/M15 setup · M5 trigger</p>
        </div>
        <button onClick={() => void runResearch()} disabled={loading} style={{ padding: "10px 14px", border: 0, borderRadius: 8, background: "#e6b84c", color: "#171717", fontWeight: 700, opacity: loading ? 0.6 : 1 }}>
          {loading ? "Researching..." : "Run Top-Down Research"}
        </button>
      </div>
      <p style={muted}>Each timeframe is assessed independently. W1 anchors direction (D1 fallback); neutral or unavailable steps are skipped, while opposing directional readings block final permission. Up to seven Twelve Data requests per manual scan; successful snapshots are reused for 60 seconds. No orders are placed.</p>
      {loading && <div style={panel}><strong style={{ color: "#e6b84c" }}>{progress}</strong></div>}
      {error && <p style={{ ...muted, color: "#fbbf24" }}>{error}</p>}
      {analysis && (
        <div style={{ marginTop: 14 }}>
          <div style={{ ...panel, borderLeft: `3px solid ${decisionColor}` }}>
            <p style={muted}>OVERALL RESEARCH DECISION</p>
            <strong style={{ fontSize: 25, color: decisionColor }}>{decision}</strong>
            <p style={muted}>{analysis.explanation}</p>
            <p style={muted}>Anchor: {analysis.anchorTimeframe ?? "Unavailable"} · Phase: {analysis.phase.replace(/_/g, " ")} · Directional context: {analysis.higherTimeframeAgreement} · Setup readings aligned: {analysis.setupTimeframeAgreement}/2</p>
            <p style={muted}>Sequential path: {analysis.path.length ? analysis.path.join(" → ") : "Awaiting a confirmed anchor"}</p>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))", gap: 8, marginTop: 10 }}>
            {analysis.rows.map(row => (
              <div key={row.timeframe} style={panel}>
                <p style={muted}>{row.timeframe} · {row.role}</p>
                <strong style={{ color: directionColor(row.direction) }}>{row.direction}</strong>
                <p style={muted}>{row.reason}</p>
              </div>
            ))}
          </div>
          {analysis.warnings.map((warning, index) => <p key={index} style={{ ...muted, color: "#fbbf24" }}>• {warning}</p>)}
        </div>
      )}
    </section>
  );
}
