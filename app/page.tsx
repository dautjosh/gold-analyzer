
import GoldChart from "./components/GoldChart";
import LiveAnalysis from "./components/LiveAnalysis";

export default function Home() {
  return (
    <main className="dashboard">
      <header className="topbar">
        <div className="brand">
          GOLD <span>AI ANALYZER</span>
        </div>
        <div className="status">● LIVE DATA CONNECTION</div>
      </header>

      <div className="main-content">
        <section className="page-heading">
          <h1>Gold Market Dashboard</h1>
          <p>
            XAU/USD market intelligence powered by validated live data.
          </p>
        </section>

        <GoldChart />

        <LiveAnalysis />

        <footer className="footer">
          GOLD AI ANALYZER · XAU/USD MARKET INTELLIGENCE
          <br />
          Analysis only. No automated trade execution.
        </footer>
      </div>
    </main>
  );
}
