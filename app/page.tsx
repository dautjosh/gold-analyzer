"use client";

import Link from "next/link";
import { useState } from "react";
import GoldChart from "./components/GoldChart";
import LiveAnalysis from "./components/LiveAnalysis";
import MultiTimeframeResearch from "./components/MultiTimeframeResearch";
import type { MultiTimeframeAnalysis } from "../lib/multi-timeframe";

export type Timeframe = "M5" | "M15" | "M30" | "H1" | "H4" | "D1";

const TIMEFRAMES: Timeframe[] = ["M5", "M15", "M30", "H1", "H4", "D1"];

export default function Home() {
  const [timeframe, setTimeframe] = useState<Timeframe>("M5");
  const [multiTimeframe, setMultiTimeframe] =
    useState<MultiTimeframeAnalysis | null>(null);

  return (
    <div className="dashboard-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Gold AI Analyzer home">
          <span className="brand-mark">G</span>
          <span className="brand-copy">
            <strong>GOLD<span> AI</span></strong>
            <small>ANALYZER</small>
          </span>
        </Link>

        <div className="topbar-right">
          <span className="instrument-chip"><span className="live-dot" /> XAU/USD</span>
          <span className="mode-chip">ANALYSIS ONLY</span>
        </div>
      </header>

      <div className="main-content">
        <section className="page-heading">
          <div>
            <p className="eyebrow">MARKET INTELLIGENCE / PRECIOUS METALS</p>
            <h1>Gold Market Overview</h1>
            <p className="heading-description">
              Live market data, technical research and multi-timeframe confluence in one workspace.
            </p>
          </div>
          <div className="market-context">
            <span className="context-label">INSTRUMENT</span>
            <strong>XAU/USD</strong>
            <span className="context-subtitle">Spot Gold · US Dollar</span>
          </div>
        </section>

        <section className="timeframe-control" aria-label="Market timeframe settings">
          <div className="timeframe-heading">
            <div>
              <p className="eyebrow">CHART & ANALYSIS SETTINGS</p>
              <h2>Selected timeframe</h2>
            </div>
            <span className="shared-setting">Shared across chart and analysis</span>
          </div>
          <div className="timeframe-buttons" role="group" aria-label="Select market timeframe">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => {
                  setTimeframe(tf);
                  setMultiTimeframe(null);
                }}
                className={timeframe === tf ? "active" : ""}
                aria-pressed={timeframe === tf}
              >
                {tf}
              </button>
            ))}
          </div>
          <p className="setting-note">
            Changing the timeframe clears the previous multi-timeframe confirmation. Load fresh analysis after switching.
          </p>
        </section>

        <div className="dashboard-section">
          <div className="section-kicker"><span>01</span> MARKET CHART</div>
          <GoldChart timeframe={timeframe} />
        </div>

        <div className="dashboard-section">
          <div className="section-kicker"><span>02</span> TECHNICAL & SMART MONEY ANALYSIS</div>
          <LiveAnalysis timeframe={timeframe} multiTimeframe={multiTimeframe} />
        </div>

        <div className="dashboard-section">
          <div className="section-kicker"><span>03</span> MULTI-TIMEFRAME RESEARCH</div>
          <MultiTimeframeResearch onAnalysis={setMultiTimeframe} />
        </div>

        <footer className="footer">
          <strong>GOLD AI ANALYZER</strong>
          <span>XAU/USD MARKET INTELLIGENCE</span>
          <p>Analysis only · No automated trade execution · Market data supplied by Twelve Data</p>
        </footer>
      </div>
    </div>
  );
}
