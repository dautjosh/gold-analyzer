"use client";

import { useState } from "react";
import type { Instrument, Timeframe } from "../page";
import { calculateIndicators } from "../../lib/indicators";
import { analyzeSMC } from "../../lib/smc";
import { analyzeFibonacci } from "../../lib/fibonacci";
import { analyzeConfluence } from "../../lib/confluence";
import { buildFallbackResearch } from "../../lib/deterministic-fallback";
import type { MultiTimeframeAnalysis } from "../../lib/multi-timeframe";

type CandleInput = { time: number; open: number; high: number; low: number; close: number };
type Props = { instrument: Instrument; timeframe: Timeframe; multiTimeframe: MultiTimeframeAnalysis | null };
type Result = {
  setupType: string;
  decision: "BUY" | "SELL" | "WAIT";
  confidence: number;
  entryLow: number; entryHigh: number; stopLoss: number;
  takeProfit1: number; takeProfit2: number; takeProfit3: number;
  marketRegime: string; timeframeRead: string; bullishCase: string; bearishCase: string;
  rationale: string; confirmations: string[]; missingConfirmations: string[]; invalidation: string; nextChecks: string[]; risks: string[]; source?: "RULE_BASED_FALLBACK";
};
const card: React.CSSProperties = { background: "#151b27", border: "1px solid #293346", borderRadius: 12, padding: 14 };
const muted: React.CSSProperties = { color: "#929db0", fontSize: 12 };

export default function AIResearchBrain({ instrument, timeframe, multiTimeframe }: Props) {
  const [strategy, setStrategy] = useState<"SCALP" | "SWING">("SCALP");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ranAt, setRanAt] = useState("");

  async function runResearch() {
    if (busy) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch(`/api/market/candles?timeframe=${timeframe}&instrument=${encodeURIComponent(instrument)}`, { cache: "no-store" });
      const market = await response.json();
      if (!response.ok || !market.success || market.dataStatus !== "FRESH" || !Array.isArray(market.candles)) {
        throw new Error(market.error || market.message || "Fresh market candles are unavailable.");
      }
      const seconds: Record<Timeframe, number> = { M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400 };
      const now = Math.floor(Date.now() / 1000);
      const closed = market.candles.filter((c: CandleInput) => c.time + seconds[timeframe] <= now);
      if (closed.length < 50) throw new Error("At least 50 completed candles are required for price-action research.");
      const indicators = calculateIndicators(closed);
      const smc = analyzeSMC(closed, seconds[timeframe] * 6);
      const fibonacci = analyzeFibonacci(closed);
      const confluence = analyzeConfluence({ candles: closed, indicators, smc, fibonacci, currentTime: now, timeframe });
      if (indicators.status !== "READY" || smc.status !== "READY") throw new Error("Technical research could not be calculated from this feed.");
      const ai = await fetch("/api/ai/research", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instrument, timeframe, strategy, candles: closed.slice(-120), indicators, smc, fibonacci, confluence, multiTimeframe })
      });
      const payload = await ai.json();
      if (ai.status === 402 && payload.code === "INSUFFICIENT_API_CREDITS") {
        const fallback = buildFallbackResearch({
          candles: closed, indicators, smc, fibonacci, strategy,
          regime: smc.trend + " structure; AI unavailable",
          maxSignalAgeSeconds: seconds[timeframe] * 6,
          multiTimeframe,
          nowMs: Date.now(),
        });
        setResult(fallback);
        setError("OpenAI credits are exhausted. Showing the local rule-based fallback instead; no AI forecast was generated.");
        setRanAt(new Date().toLocaleString());
        return;
      }
      if (!ai.ok || !payload.success) throw new Error(payload.error || "AI research failed.");
      setResult(payload.analysis); setRanAt(new Date().toLocaleString());
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI research failed.");
    } finally { setBusy(false); }
  }

  const price = (n: number) => n > 0 ? n.toFixed(instrument === "BTC/USD" ? 2 : 2) : "—";
  const decisionColor = result?.decision === "BUY" ? "#4ade80" : result?.decision === "SELL" ? "#fb7185" : "#fbbf24";

  return (
    <section style={{ ...card, borderLeft: "3px solid #8b9cf6", color: "#f3f4f6" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div><h3 style={{ margin: 0, fontSize: 18 }}>AI RESEARCH BRAIN</h3><p style={muted}>OpenAI analysis with local fallback · completed candles · no trade execution</p></div>
        <button onClick={() => void runResearch()} disabled={busy} style={{ padding: "10px 14px", border: 0, borderRadius: 8, background: "#a5b4fc", color: "#111827", fontWeight: 700, opacity: busy ? 0.6 : 1 }}>
          {busy ? "Researching..." : "Run AI Research"}
        </button>
      </div>
      <div style={{ display: "flex", gap: 8, margin: "12px 0" }}><button type="button" onClick={() => { setStrategy("SCALP"); setResult(null); }} aria-pressed={strategy === "SCALP"} style={{ padding: "9px 13px", borderRadius: 8, border: "1px solid #59627a", background: strategy === "SCALP" ? "#a5b4fc" : "#202838", color: strategy === "SCALP" ? "#111827" : "#e5e7eb", fontWeight: 700 }}>SCALPER ENTRY</button><button type="button" onClick={() => { setStrategy("SWING"); setResult(null); }} aria-pressed={strategy === "SWING"} style={{ padding: "9px 13px", borderRadius: 8, border: "1px solid #59627a", background: strategy === "SWING" ? "#a5b4fc" : "#202838", color: strategy === "SWING" ? "#111827" : "#e5e7eb", fontWeight: 700 }}>SWING ENTRY</button></div>
      <p style={muted}>{strategy === "SCALP" ? "Scalping: M15 setup + M5 trigger; M30/H1 must not oppose. Tighter entry and risk zones." : "Swing: D1/H4/H1 structure + M30/M15 setup; M5 trigger is not required. Wider structural pullback zones."}</p>
      <p style={muted}>Reads market structure, liquidity, supply/demand, Fibonacci and ATR. The engine ranks trend pullbacks, sweep reversals, breakout retests, range reversals and volatility expansions; chart patterns are supporting evidence, not standalone signals. Analysis only; no trade execution.</p>
      {error && <p role="alert" style={{ color: "#ffb4bd" }}>{error}</p>}
      {result && <>
        {result.source === "RULE_BASED_FALLBACK" && <p style={{ ...muted, color: "#fbbf24" }}>RULE-BASED FALLBACK · not AI-generated · not independently backtested</p>}
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 12, margin: "14px 0" }}>
          <strong style={{ color: decisionColor, fontSize: 25 }}>{result.decision}</strong>\n          <span style={muted}>Strategy: {result.setupType.replaceAll("_", " ")}</span>
          <span style={muted}>Evidence confidence: {result.confidence}% · not probability of profit</span>
        </div>
        {result.decision !== "WAIT" && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(120px,1fr))", gap: 8 }}>
          <div style={card}><p style={muted}>{strategy === "SCALP" ? "SCALP ENTRY ZONE" : "SWING ENTRY ZONE"}</p><strong>{price(result.entryLow)} – {price(result.entryHigh)}</strong></div>
          <div style={card}><p style={muted}>STOP LOSS</p><strong style={{ color: "#fb7185" }}>{price(result.stopLoss)}</strong></div>
          <div style={card}><p style={muted}>TP1</p><strong style={{ color: "#4ade80" }}>{price(result.takeProfit1)}</strong></div>
          <div style={card}><p style={muted}>TP2</p><strong style={{ color: "#4ade80" }}>{price(result.takeProfit2)}</strong></div>
          <div style={card}><p style={muted}>TP3</p><strong style={{ color: "#4ade80" }}>{price(result.takeProfit3)}</strong></div>
        </div>}
        <div style={{ ...card, marginTop: 12 }}><strong>MARKET REGIME</strong><p>{result.marketRegime}</p><strong>TIMEFRAME READING</strong><p>{result.timeframeRead}</p></div>
        <p>{result.rationale}</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 8 }}>
          <div style={card}><strong style={{ color: "#4ade80" }}>BULLISH CASE</strong><p>{result.bullishCase}</p></div>
          <div style={card}><strong style={{ color: "#fb7185" }}>BEARISH CASE</strong><p>{result.bearishCase}</p></div>
        </div>
        {result.confirmations.length > 0 && <><strong>Confirmed evidence</strong><ul style={muted}>{result.confirmations.map((x,i)=><li key={i}>{x}</li>)}</ul></>}
        {result.missingConfirmations.length > 0 && <><strong>What is still missing</strong><ul style={muted}>{result.missingConfirmations.map((x,i)=><li key={i}>{x}</li>)}</ul></>}
        {result.nextChecks.length > 0 && <><strong>What to watch next</strong><ul style={muted}>{result.nextChecks.map((x,i)=><li key={i}>{x}</li>)}</ul></>}
        <div style={card}><strong>INVALIDATION</strong><p>{result.invalidation}</p></div>
        {result.risks.length > 0 && <><strong>Risks</strong><ul style={muted}>{result.risks.map((x,i)=><li key={i}>{x}</li>)}</ul></>}
        <p style={muted}>Strategy: {strategy === "SCALP" ? "Scalper" : "Swing"} · Research generated: {ranAt}. Refresh to obtain a new assessment.</p>
      </>}
    </section>
  );
}
