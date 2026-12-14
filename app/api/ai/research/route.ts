import { NextRequest, NextResponse } from "next/server";
import { detectMarketRegime } from "../../../../lib/market-regime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CandleInput = { time: number; open: number; high: number; low: number; close: number };
type OpenAIResponse = { output_text?: string; output?: Array<{ content?: Array<{ type: string; text?: string }> }> };
type ResearchResult = { decision: "BUY" | "SELL" | "WAIT"; confidence: number; strategy: "SCALP" | "SWING"; entryLow: number; entryHigh: number; stopLoss: number; takeProfit1: number; takeProfit2: number; takeProfit3: number; marketRegime: string; timeframeRead: string; bullishCase: string; bearishCase: string; rationale: string; confirmations: string[]; missingConfirmations: string[]; invalidation: string; nextChecks: string[]; risks: string[] };
const requestHistory = new Map<string, number[]>();

const schema = {
  type: "object",
  additionalProperties: false,
  properties: {
    decision: { type: "string", enum: ["BUY", "SELL", "WAIT"] },
    confidence: { type: "integer", minimum: 0, maximum: 100 },
    entryLow: { type: "number" },
    entryHigh: { type: "number" },
    stopLoss: { type: "number" },
    takeProfit1: { type: "number" },
    takeProfit2: { type: "number" },
    takeProfit3: { type: "number" },
    marketRegime: { type: "string" },
    timeframeRead: { type: "string" },
    bullishCase: { type: "string" },
    bearishCase: { type: "string" },
    rationale: { type: "string" },
    confirmations: { type: "array", items: { type: "string" } },
    missingConfirmations: { type: "array", items: { type: "string" } },
    invalidation: { type: "string" },
    nextChecks: { type: "array", items: { type: "string" } },
    risks: { type: "array", items: { type: "string" } }
  },
  required: ["decision", "confidence", "entryLow", "entryHigh", "stopLoss", "takeProfit1", "takeProfit2", "takeProfit3", "marketRegime", "timeframeRead", "bullishCase", "bearishCase", "rationale", "confirmations", "missingConfirmations", "invalidation", "nextChecks", "risks"]
} as const;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

const TIMEFRAME_SECONDS: Record<string, number> = {
  M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function allowRequest(ip: string, now: number): boolean {
  const recent = (requestHistory.get(ip) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= 3) {
    requestHistory.set(ip, recent);
    return false;
  }
  recent.push(now);
  requestHistory.set(ip, recent);
  return true;
}

export async function POST(request: NextRequest) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "OPENAI_API_KEY is not configured on the server." }, { status: 503 });
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  const clientIp = forwardedFor?.split(",")[0]?.trim() || "unknown";
  if (!allowRequest(clientIp, Date.now())) {
    return NextResponse.json({ error: "AI research limit reached. Please wait one minute before trying again." }, { status: 429 });
  }

  try {
    // Check the actual body bytes; content-length may be absent or untrustworthy.
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 100_000) {
      return NextResponse.json({ error: "Research payload is too large." }, { status: 413 });
    }
    const body = JSON.parse(rawBody);
    const { instrument, timeframe, strategy, candles, indicators, smc, fibonacci, confluence, multiTimeframe } = body ?? {};

    if (!["XAU/USD", "BTC/USD"].includes(instrument) ||
        !["M5", "M15", "M30", "H1", "H4", "D1"].includes(timeframe) ||
        !["SCALP", "SWING"].includes(strategy) ||
        !Array.isArray(candles) || candles.length < 50 || candles.length > 200 ||
        !indicators || !smc || !fibonacci || !confluence) {
      return NextResponse.json({ error: "Invalid or incomplete market research payload." }, { status: 400 });
    }

    const validCandles = candles.every((c: CandleInput, index: number) =>
      finite(c.time) && finite(c.open) && finite(c.high) && finite(c.low) && finite(c.close) &&
      c.time > 0 && c.open > 0 && c.low > 0 && c.high >= c.low &&
      c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close) &&
      (index === 0 || c.time > candles[index - 1].time)
    );
    if (!validCandles) return NextResponse.json({ error: "Invalid or unordered candle data supplied." }, { status: 400 });

    const latest = candles[candles.length - 1];
    const atr = indicators.atr14;
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (latest.time + TIMEFRAME_SECONDS[timeframe] > nowSeconds) {
      return NextResponse.json({ error: "The latest candle is not yet complete. Refresh market data and retry." }, { status: 400 });
    }
    const requiredIndicators = [
      indicators.ema20, indicators.ema50, indicators.ema200, indicators.rsi14,
      indicators.macd, indicators.macdSignal, indicators.macdHistogram, indicators.atr14, indicators.adx14,
    ];
    if (requiredIndicators.some((value: unknown) => !finite(value)) ||
        indicators.rsi14 < 0 || indicators.rsi14 > 100 || !finite(atr) || atr <= 0 ||
        !isRecord(smc) || !isRecord(fibonacci) || !isRecord(confluence)) {
      return NextResponse.json({ error: "Required market indicators or analysis structures are unavailable." }, { status: 400 });
    }

    const regime = detectMarketRegime({ candles, indicators });

    // Never let an old or partial scan masquerade as current multi-timeframe confirmation.
    const mtfRows = isRecord(multiTimeframe) && Array.isArray(multiTimeframe.rows)
      ? multiTimeframe.rows : [];
    const mtfTimeframes = mtfRows.map((row: unknown) =>
      isRecord(row) ? row.timeframe : null
    );
    const usableMultiTimeframe = isRecord(multiTimeframe) &&
      multiTimeframe.status === "READY" &&
      finite(multiTimeframe.generatedAt) &&
      nowSeconds * 1000 - multiTimeframe.generatedAt <= 120_000 &&
      multiTimeframe.generatedAt <= Date.now() + 5_000 &&
      mtfRows.length === 6 &&
      new Set(mtfTimeframes).size === 6 &&
      ["D1", "H4", "H1", "M30", "M15", "M5"].every((tf) => mtfTimeframes.includes(tf))
      ? multiTimeframe : null;

    const prompt = {
      instrument, timeframe, strategy, currentPrice: latest.close, atr,
      candles: candles.slice(-80),
      indicators, smartMoney: smc, fibonacci, confluence,
      multiTimeframe: usableMultiTimeframe,
      deterministicMarketRegime: regime,
      constraints: [
        "Use only the supplied completed-candle market evidence. Never invent external prices or news.",
        "Interpret all indicators together; RSI and MACD are correlated momentum evidence, not independent votes.",
        "Consider D1/H4/H1 context, M30/M15 setup and M5 trigger when multi-timeframe data is supplied.",
        "Explain bullish and bearish evidence separately, then identify the exact timeframe disagreement and missing confirmations.",
        "Use deterministicMarketRegime as the authoritative regime classification; do not relabel it based on intuition. Explain its evidence and blocked strategies.",
        strategy === "SCALP" ? "SCALP mode: use M15 for setup and M5 for trigger. Both must confirm the same direction. M30 and H1 must not show an opposing confirmed direction. D1/H4 are context, not mandatory directional votes. Build a tighter pullback/retest entry zone; if the scan lacks these conditions, WAIT." : "SWING mode: at least two of D1/H4/H1 must confirm the same direction with no opposing confirmed macro direction. At least one of M30/M15 must confirm that direction and neither may oppose it. M5 is not required for a swing entry. Build a wider structural pullback entry zone; if the scan lacks these conditions, WAIT.",
        "If the strategy-specific timeframe conditions are not satisfied, the decision MUST be WAIT and every price field MUST be 0.",
        "Never let a bullish M5 trigger override neutral or bearish higher-timeframe evidence. Never invent a future condition as if it has already happened.",
        "For WAIT, give observable next checks and a clear invalidation condition; do not manufacture entry, stop or targets.",
        "Return WAIT if evidence is conflicting, stale, incomplete, the deterministic regime is UNCLEAR or TRANSITION, or no defensible setup exists.",
        "For BUY, entry and stop must be below/around current price as a pullback idea, stopLoss below entry, targets above entry.",
        "For SELL, entry and stop must be above/around current price as a rally idea, stopLoss above entry, targets below entry.",
        "Choose a realistic entry zone near current price, no farther than 2.5 ATR from current price.",
        "Set targets in increasing reward distance and aim for at least 1.5 reward/risk to TP1.",
        "If decision is WAIT, set all six price fields to 0.",
        "Confidence is an estimate of evidence quality, not a probability of profit."
      ]
    };

    const upstream = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-5.4-mini",
        instructions: "You are a rigorous multi-timeframe market research analyst. Respect the selected SCALP or SWING strategy and use its separate timeframe rules. For SCALP, prioritize M15 setup and M5 trigger; for SWING, prioritize D1/H4/H1 structure and M30/M15 pullback. Do not apply the scalp M5 trigger requirement to swing trades. First assess data quality and market regime, then compare independent evidence and timeframe alignment. Separate observed facts from conditional scenarios. Explain both bullish and bearish cases, identify missing confirmations and invalidation. Never claim a setup is ready unless the supplied six-timeframe scan is ALIGNED in the same direction. Never fabricate prices, events, volume, news or missing data. Confidence measures evidence quality, never probability of profit. Return only the required structured result.",
        input: JSON.stringify(prompt),
        text: { format: { type: "json_schema", name: "market_research", strict: true, schema } },
        max_output_tokens: 1200
      }),
      signal: AbortSignal.timeout(30000)
    });

    if (!upstream.ok) {
      const detail = await upstream.text();
      let upstreamCode = "";
      let upstreamType = "";
      try {
        const parsed = JSON.parse(detail) as { error?: { code?: string; type?: string } };
        upstreamCode = parsed.error?.code ?? "";
        upstreamType = parsed.error?.type ?? "";
      } catch {
        // Do not expose raw upstream response details to the browser.
      }
      console.error("OpenAI research request failed:", upstream.status, upstreamCode || upstreamType || "unclassified");

      if (upstreamCode === "insufficient_quota" ||
          upstreamCode === "billing_hard_limit_reached" ||
          upstreamType === "insufficient_quota") {
        return NextResponse.json({
          success: false,
          code: "INSUFFICIENT_API_CREDITS",
          error: "OpenAI API credits are exhausted. Add API credits in the OpenAI Platform billing page, then retry. No change to your app settings is required."
        }, { status: 402 });
      }
      if (upstream.status === 429 || upstreamCode === "rate_limit_exceeded") {
        return NextResponse.json({
          success: false,
          code: "OPENAI_RATE_LIMIT",
          error: "OpenAI is temporarily rate-limiting requests. Wait a minute and try again."
        }, { status: 429 });
      }
      if (upstream.status === 401) {
        return NextResponse.json({
          success: false,
          code: "OPENAI_AUTH_ERROR",
          error: "OpenAI rejected the server API key. Check the OPENAI_API_KEY environment variable in Vercel."
        }, { status: 503 });
      }
      if (upstream.status === 403 || upstream.status === 404) {
        return NextResponse.json({
          success: false,
          code: "OPENAI_MODEL_ACCESS",
          error: "The configured OpenAI model is unavailable to this API project. Check OPENAI_MODEL and project model access."
        }, { status: 503 });
      }
      return NextResponse.json({
        success: false,
        code: "OPENAI_UNAVAILABLE",
        error: "OpenAI research is temporarily unavailable. Please retry later."
      }, { status: 502 });
    }

    const result = await upstream.json() as OpenAIResponse & { status?: string; incomplete_details?: unknown };
    if (result.status === "incomplete" || result.incomplete_details) {
      return NextResponse.json({ error: "AI research was incomplete. Please run it again." }, { status: 502 });
    }
    const outputText = result.output_text ||
      result.output?.flatMap((item) => item.content ?? []).find((item) => item.type === "output_text")?.text;
    if (!outputText) return NextResponse.json({ error: "AI returned no usable research result." }, { status: 502 });

    const analysis = JSON.parse(outputText) as ResearchResult;
    analysis.marketRegime = `${regime.summary} Evidence: ${regime.evidence.join(" ")}`;
    const numeric = [analysis.entryLow, analysis.entryHigh, analysis.stopLoss, analysis.takeProfit1, analysis.takeProfit2, analysis.takeProfit3];
    if (!["BUY", "SELL", "WAIT"].includes(analysis.decision) ||
        !Number.isInteger(analysis.confidence) || analysis.confidence < 0 || analysis.confidence > 100 ||
        !numeric.every((value) => finite(value) && Math.abs(value) < 1e12) ||
        typeof analysis.rationale !== "string" || analysis.rationale.length > 1200 ||
        ![analysis.marketRegime, analysis.timeframeRead, analysis.bullishCase, analysis.bearishCase, analysis.invalidation].every((item) => typeof item === "string" && item.length <= 500) ||
        !Array.isArray(analysis.confirmations) || analysis.confirmations.length > 8 ||
        !analysis.confirmations.every((item) => typeof item === "string" && item.length <= 240) ||
        !Array.isArray(analysis.missingConfirmations) || analysis.missingConfirmations.length > 8 ||
        !analysis.missingConfirmations.every((item) => typeof item === "string" && item.length <= 240) ||
        !Array.isArray(analysis.nextChecks) || analysis.nextChecks.length > 8 ||
        !analysis.nextChecks.every((item) => typeof item === "string" && item.length <= 240) ||
        !Array.isArray(analysis.risks) || analysis.risks.length > 8 ||
        !analysis.risks.every((item) => typeof item === "string" && item.length <= 240)) {
      return NextResponse.json({ error: "AI result failed output validation." }, { status: 502 });
    }

    const rows = usableMultiTimeframe && Array.isArray(usableMultiTimeframe.rows) ? usableMultiTimeframe.rows : [];
    const directionAt = (tf: string) => rows.find((row: unknown) => isRecord(row) && row.timeframe === tf)?.direction;
    const same = (value: unknown, direction: "BULLISH" | "BEARISH") => value === direction;
    let alignedDirection: "BUY" | "SELL" | "WAIT" = "WAIT";
    if (usableMultiTimeframe) {
      for (const direction of ["BULLISH", "BEARISH"] as const) {
        const macro = ["D1", "H4", "H1"].map(directionAt);
        const setup = ["M30", "M15"].map(directionAt);
        const m5 = directionAt("M5");
        const h1 = directionAt("H1");
        const m30 = directionAt("M30");
        const scalpReady = same(directionAt("M15"), direction) && same(m5, direction) &&
          (!same(m30, direction === "BULLISH" ? "BEARISH" : "BULLISH")) &&
          (!same(h1, direction === "BULLISH" ? "BEARISH" : "BULLISH"));
        const macroCount = macro.filter(value => same(value, direction)).length;
        const macroOpposed = macro.some(value => same(value, direction === "BULLISH" ? "BEARISH" : "BULLISH"));
        const setupOpposed = setup.some(value => same(value, direction === "BULLISH" ? "BEARISH" : "BULLISH"));
        const swingReady = macroCount >= 2 && !macroOpposed &&
          setup.some(value => same(value, direction)) && !setupOpposed;
        if ((strategy === "SCALP" && scalpReady) || (strategy === "SWING" && swingReady)) {
          alignedDirection = direction === "BULLISH" ? "BUY" : "SELL";
          break;
        }
      }
    }
    const regimeBlocksDirectionalEntry = ["HIGH_VOLATILITY", "TRANSITION", "UNCLEAR"].includes(regime.label);
    if (analysis.decision !== "WAIT" && regimeBlocksDirectionalEntry) {
      analysis.decision = "WAIT";
      analysis.entryLow = analysis.entryHigh = analysis.stopLoss = 0;
      analysis.takeProfit1 = analysis.takeProfit2 = analysis.takeProfit3 = 0;
      analysis.risks = [...analysis.risks, `Deterministic regime filter (${regime.label}) blocks a directional entry.`].slice(0, 8);
      analysis.missingConfirmations = [...analysis.missingConfirmations, ...regime.blockedReasons].slice(0, 8);
      analysis.rationale = `WAIT: deterministic market-regime filter classified conditions as ${regime.label}. No trade levels are authorized.`;
    }

    if (analysis.decision !== "WAIT" && analysis.decision !== alignedDirection) {
      analysis.decision = "WAIT";
      analysis.risks = [...analysis.risks, `The ${strategy.toLowerCase()}-specific timeframe conditions do not confirm this proposed direction; trade levels are blocked.`];
      analysis.missingConfirmations = [...analysis.missingConfirmations, strategy === "SCALP" ? "Wait for M15 setup and M5 trigger to agree, with no opposing M30/H1 direction." : "Wait for at least two of D1/H4/H1 and at least one of M30/M15 to agree, with no opposing confirmed direction."];
      analysis.rationale = `The AI identified a possible direction, but the ${strategy.toLowerCase()} timeframe safety rules do not confirm it. WAIT; no trade levels are issued.`;
    }

    if (analysis.decision === "WAIT") {
      analysis.entryLow = analysis.entryHigh = analysis.stopLoss = 0;
      analysis.takeProfit1 = analysis.takeProfit2 = analysis.takeProfit3 = 0;
    } else {
      const long = analysis.decision === "BUY";
      const entry = (analysis.entryLow + analysis.entryHigh) / 2;
      const risk = long ? entry - analysis.stopLoss : analysis.stopLoss - entry;
      const reward = long ? analysis.takeProfit1 - entry : entry - analysis.takeProfit1;
      const withinRange = analysis.entryLow > 0 && analysis.entryHigh >= analysis.entryLow &&
        Math.abs(entry - latest.close) <= atr * 2.5;
      const correctSideOfMarket = long
        ? entry <= latest.close + atr * 0.25
        : entry >= latest.close - atr * 0.25;
      const directional = long
        ? analysis.stopLoss < analysis.entryLow && analysis.takeProfit1 > entry &&
          analysis.takeProfit2 > analysis.takeProfit1 && analysis.takeProfit3 > analysis.takeProfit2
        : analysis.stopLoss > analysis.entryHigh && analysis.takeProfit1 < entry &&
          analysis.takeProfit2 < analysis.takeProfit1 && analysis.takeProfit3 < analysis.takeProfit2;
      if (!withinRange || !correctSideOfMarket || !directional || risk <= 0 || reward / risk < 1.5) {
        analysis.decision = "WAIT";
        analysis.entryLow = analysis.entryHigh = analysis.stopLoss = 0;
        analysis.takeProfit1 = analysis.takeProfit2 = analysis.takeProfit3 = 0;
        analysis.risks = [...analysis.risks, "The proposed prices failed independent server-side risk validation; no trade levels are issued."];
        analysis.missingConfirmations = [...analysis.missingConfirmations, "A price zone, structural stop and TP1 with at least 1.5:1 reward/risk must pass server validation."];
        analysis.rationale = "AI found a possible direction, but its proposed levels failed risk validation. Wait for a valid setup.";
      }
    }

    return NextResponse.json({ success: true, analysis: { ...analysis, strategy }, model: process.env.OPENAI_MODEL || "gpt-5.4-mini" });
  } catch (error) {
    console.error("AI research error:", error);
    return NextResponse.json({ error: "Unable to complete AI market research. Please retry." }, { status: 500 });
  }
}
