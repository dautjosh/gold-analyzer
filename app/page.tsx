
"use client";

import { useEffect, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  ColorType,
} from "lightweight-charts";

const timeframes = ["M5", "M15", "M30", "H1", "H4", "D1"];

function GoldChart() {
  const chartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chartRef.current) return;

    const chart = createChart(chartRef.current, {
      width: chartRef.current.clientWidth,
      height: 380,
      layout: {
        background: { type: ColorType.Solid, color: "#0d131d" },
        textColor: "#8994a5",
      },
      grid: {
        vertLines: { color: "#192332" },
        horzLines: { color: "#192332" },
      },
      rightPriceScale: {
        borderColor: "#253042",
      },
      timeScale: {
        borderColor: "#253042",
        timeVisible: true,
      },
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#19c784",
      downColor: "#f05b65",
      borderUpColor: "#19c784",
      borderDownColor: "#f05b65",
      wickUpColor: "#19c784",
      wickDownColor: "#f05b65",
    });

    const prices = [
      2650, 2654, 2651, 2658, 2662,
      2657, 2665, 2669, 2664, 2671,
      2675, 2670, 2666, 2672, 2678,
      2674, 2681, 2677, 2685, 2690,
      2684, 2688, 2694, 2691, 2698,
      2702, 2696, 2700, 2707, 2704
    ];

    const candles = prices.map((price, i) => {
      const date = new Date(Date.UTC(2026, 10, 1 + i));

      return {
        time: date.toISOString().slice(0, 10),
        open: price - 2,
        high: price + 4,
        low: price - 5,
        close: price,
      };
    });

    series.setData(candles);
    chart.timeScale().fitContent();

    const observer = new ResizeObserver(() => {
      if (chartRef.current) {
        chart.applyOptions({
          width: chartRef.current.clientWidth,
        });
      }
    });

    observer.observe(chartRef.current);

    return () => {
      observer.disconnect();
      chart.remove();
    };
  }, []);

  return <div ref={chartRef} className="chart-container" />;
}

export default function Home() {
  const [timeframe, setTimeframe] = useState("M15");

  return (
    <main className="dashboard">

      <header className="topbar">
        <div className="brand">
          GOLD <span>AI ANALYZER</span>
        </div>
        <div className="status">
          ● DEMO MODE
        </div>
      </header>

      <div className="main-content">

        <section className="page-heading">
          <h1>Gold Market Dashboard</h1>
          <p>
            AI-powered XAUUSD technical and Smart Money analysis
          </p>
        </section>

        <section className="market-grid">

          <div className="card">
            <div className="card-label">MARKET</div>
            <div className="card-value gold-text">XAUUSD</div>
            <p className="muted">Gold / US Dollar</p>
          </div>

          <div className="card">
            <div className="card-label">MARKET PRICE</div>
            <div className="card-value">DEMO</div>
            <p className="muted">Live feed not connected</p>
          </div>

          <div className="card">
            <div className="card-label">MARKET TREND</div>
            <div className="card-value green-text">BULLISH*</div>
            <p className="muted">Illustrative sample</p>
          </div>

          <div className="card">
            <div className="card-label">AI CONFIDENCE</div>
            <div className="card-value gold-text">--</div>
            <p className="muted">Awaiting analysis engine</p>
          </div>

        </section>

        <section className="workspace">

          <div className="card">
            <div className="section-title">
              XAUUSD PRICE CHART
            </div>

            <div className="timeframes">
              {timeframes.map((tf) => (
                <button
                  key={tf}
                  className={timeframe === tf ? "active" : ""}
                  onClick={() => setTimeframe(tf)}
                >
                  {tf}
                </button>
              ))}
            </div>

            <GoldChart />

            <p className="muted" style={{ marginTop: 12 }}>
              Selected timeframe: {timeframe} · Historical
              sample candles · Not live market data
            </p>
          </div>

          <div className="card">
            <div className="section-title">
              AI TRADING SIGNAL
            </div>

            <div className="signal">
              <div className="muted">CURRENT RECOMMENDATION</div>
              <h2 className="gold-text">WAIT</h2>
              <p className="muted">
                Analysis engine not yet connected
              </p>
            </div>

            <div style={{ marginTop: 20 }}>
              <div className="indicator-row">
                <span>Entry</span>
                <strong>--</strong>
              </div>
              <div className="indicator-row">
                <span>Stop Loss</span>
                <strong>--</strong>
              </div>
              <div className="indicator-row">
                <span>Take Profit 1</span>
                <strong>--</strong>
              </div>
              <div className="indicator-row">
                <span>Take Profit 2</span>
                <strong>--</strong>
              </div>
              <div className="indicator-row">
                <span>Risk / Reward</span>
                <strong>--</strong>
              </div>
            </div>
          </div>

        </section>

        <section className="analysis-grid">

          <div className="card">
            <div className="section-title">
              TECHNICAL INDICATORS
            </div>

            {["EMA 20 / 50 / 200", "RSI 14", "MACD", "ATR 14", "VWAP", "ADX"].map((item) => (
              <div className="indicator-row" key={item}>
                <span>{item}</span>
                <span className="muted">Awaiting data</span>
              </div>
            ))}
          </div>

          <div className="card">
            <div className="section-title">
              SMART MONEY CONCEPTS
            </div>

            {[
              "Market Structure",
              "Break of Structure (BOS)",
              "Change of Character (CHoCH)",
              "Order Blocks",
              "Fair Value Gaps",
              "Liquidity Sweeps"
            ].map((item) => (
              <div className="indicator-row" key={item}>
                <span>{item}</span>
                <span className="muted">Pending</span>
              </div>
            ))}
          </div>

          <div className="card">
            <div className="section-title">
              MARKET ANALYSIS
            </div>

            <div className="indicator-row">
              <span>Trend Direction</span>
              <strong>--</strong>
            </div>
            <div className="indicator-row">
              <span>Market Structure</span>
              <strong>--</strong>
            </div>
            <div className="indicator-row">
              <span>Support</span>
              <strong>--</strong>
            </div>
            <div className="indicator-row">
              <span>Resistance</span>
              <strong>--</strong>
            </div>
            <div className="indicator-row">
              <span>Volatility</span>
              <strong>--</strong>
            </div>
          </div>

        </section>

        <div className="footer">
          GOLD AI ANALYZER · XAUUSD TRADING INTELLIGENCE
          <br />
          Demo interface. Not financial advice.
        </div>

      </div>
    </main>
  );
}
