# Gold AI Analyzer

XAU/USD market-research dashboard. This application is **analysis-only**: it does not connect to a broker account and does not place, modify, or close orders.

## Current capabilities

- Twelve Data XAU/USD OHLC feed through a server-side API route.
- Six supported chart/research timeframes: M5, M15, M30, H1, H4 and D1.
- EMA, RSI, MACD, ATR and ADX calculations.
- Smart Money Concepts research: confirmed swing structure, BOS/CHoCH, fair-value gaps, order blocks and liquidity sweeps.
- Fibonacci retracement research using confirmed alternating swings; Fibonacci is not treated as a signal without completed-candle rejection.
- Independent evidence confluence and a conservative WAIT-first trade-plan builder.
- Manual six-timeframe research orchestration. A fresh scan can request up to six provider intervals; successful results are cached in the browser view for 60 seconds.
- No automated trade execution and no claim of a continuously running background agent. Monitoring between visits/scans requires a separately deployed scheduled worker.

## Requirements

- Node.js 20 or later
- npm
- A Twelve Data API key

## Local setup

1. Install dependencies: `npm install`
2. Create `.env.local` in the project root (never commit this file):
   ```env
   TWELVE_DATA_API_KEY=your_twelve_data_key
   ```
3. Run the development server: `npm run dev`
4. Open `http://localhost:3000`

The market endpoint is `/api/market/candles?timeframe=M15`. Supported values are M5, M15, M30, H1, H4 and D1. The key remains server-side and must not be exposed in client code.

## Validation

- `npm test` runs deterministic indicator, Smart Money Concepts and multi-timeframe regression tests, including missing, duplicate and conflicting timeframe fail-safe cases.
- `npm run build` performs the optimized Next.js production build and TypeScript validation.
- `npm run lint` runs ESLint; resolve all reported issues before release.

GitHub Actions runs the deterministic test suite, ESLint and optimized production build for development-branch pushes and pull requests.

## Deployment

1. Import the repository into Vercel.
2. Set `TWELVE_DATA_API_KEY` in the Vercel project's Environment Variables for Preview and Production as appropriate.
3. Deploy a Preview from the development branch and test it before promoting a release.
4. Verify the chart and analysis for every timeframe, manual six-timeframe scan, stale/provider-error handling, and the absence of any order-execution path.

Do not deploy without the environment variable. Do not treat a WAIT/BUY_BIAS/SELL_BIAS research label as a broker instruction. The displayed spot XAU/USD feed may differ from an individual broker's XAUUSD quote; spot-market volume may be unavailable.

## Data integrity notes

- Analysis engines use completed candles for their research calculations.
- Missing, stale or insufficient provider data must not be represented as a valid directional signal.
- A manual six-timeframe scan may consume up to six Twelve Data requests; avoid repeated scans when provider quota is limited.
- Fibonacci levels, SMC detections and reward/risk plans are rule-based research outputs, not independently proven profitable strategies.
