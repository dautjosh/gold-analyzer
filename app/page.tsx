
"use client";

import { useState } from "react";
import GoldChart from "./components/GoldChart";
import LiveAnalysis from "./components/LiveAnalysis";
import MultiTimeframeResearch from "./components/MultiTimeframeResearch";
import type { MultiTimeframeAnalysis } from "../lib/multi-timeframe";

export type Timeframe = "M5" | "M15" | "M30" | "H1" | "H4" | "D1";

export default function Home() {
  const [timeframe, setTimeframe] = useState<Timeframe>("M5");
  const [multiTimeframe, setMultiTimeframe] = useState<MultiTimeframeAnalysis | null>(null);

  return (
    <main className="dashboard">
      <header className="topbar">
        <div className="brand">
          GOLD <span>AI ANALYZER</span>
        </div>
        <div className="status">ANALYSIS ONLY</div>
      </header>

      <div className="main-content">
        <section className="page-heading">
          <h1>Gold Market Dashboard</h1>
          <p>
            XAU/USD market intelligence powered by validated live data.
          </p>
        </section>

        <section className="timeframe-control">
          <h3>SELECT MARKET TIMEFRAME</h3>
          <div className="timeframe-buttons">
            {(["M5", "M15", "M30", "H1", "H4", "D1"] as Timeframe[]).map((tf) => (
              <button
                key={tf}
                onClick={() => { setTimeframe(tf); setMultiTimeframe(null); }}
                className={timeframe === tf ? "active" : ""}
              >
                {tf}
              </button>
            ))}
          </div>
          <p>Both chart and analysis use the selected timeframe.</p>
        </section>

        <GoldChart timeframe={timeframe} />

        <LiveAnalysis timeframe={timeframe} multiTimeframe={multiTimeframe} />

        <MultiTimeframeResearch onAnalysis={setMultiTimeframe} />

        <footer className="footer">
          GOLD AI ANALYZER · XAU/USD MARKET INTELLIGENCE
          <br />
          Analysis only. No automated trade execution.
        </footer>
      </div>
    </main>
  );
}
