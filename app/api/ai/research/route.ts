import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CandleInput = { time: number; open: number; high: number; low: number; close: number };
type OpenAIResponse = { output_text?: string; output?: Array<{ content?: Array<{ type: string; text?: string }> }> };
type ResearchResult = { decision: "BUY" | "SELL" | "WAIT"; confidence: number; entryLow: number; entryHigh: number; stopLoss: number; takeProfit1: number; takeProfit2: number; takeProfit3: number; rationale: string; confirmations: string[]; risks: string[] };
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
    rationale: { type: "string" },
    confirmations: { type: "array", items: { type: "string" } },
    risks: { type: "array", items: { type: "string" } }
  },
  required: ["decision", "confidence", "entryLow", "entryHigh", "stopLoss", "takeProfit1", "takeProfit2", "takeProfit3", "rationale", "confirmations", "risks"]
} as const;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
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

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 100_000) {
    return NextResponse.json({ error: "Research payload is too large." }, { status: 413 });
  }

  try {
    const body = await request.json();
    const { instrument, timeframe, candles, indicators, smc, fibonacci, confluence, multiTimeframe } = body ?? {};

    if (!["XAU/USD", "BTC/USD"].includes(instrument) ||
        !["M5", "M15", "M30", "H1", "H4", "D1"].includes(timeframe) ||
        !Array.isArray(candles) || candles.length < 50 || candles.length > 200 ||
        !indicators || !smc || !fibonacci || !confluence) {
      return NextResponse.json({ error: "Invalid or incomplete market research payload." }, { status: 400 });
    }

    const validCandles = candles.every((c: CandleInput) =>
      finite(c.time) && finite(c.open) && finite(c.high) && finite(c.low) && finite(c.close) &&
      c.open > 0 && c.low > 0 && c.high >= c.low && c.high >= Math.max(c.open, c.close) &&
      c.low <= Math.min(c.open, c.close)
    );
    if (!validCandles) return NextResponse.json({ error: "Invalid candle data supplied." }, { status: 400 });

    const latest = candles[candles.length - 1];
    const atr = indicators.atr14;
    if (!finite(latest.close) || !finite(atr) || atr <= 0) {
      return NextResponse.json({ error: "Latest price or ATR is unavailable." }, { status: 400 });
    }

    const prompt = {
      instrument, timeframe, currentPrice: latest.close, atr,
      candles: candles.slice(-80),
      indicators, smartMoney: smc, fibonacci, confluence, multiTimeframe,
      constraints: [
        "Use only the supplied completed-candle market evidence. Never invent external prices or news.",
        "Interpret all indicators together; RSI and MACD are correlated momentum evidence, not independent votes.",
        "Consider D1/H4/H1 context, M30/M15 setup and M5 trigger when multi-timeframe data is supplied.",
        "Return WAIT if evidence is conflicting, stale, incomplete, or no defensible setup exists.",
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
        instructions: "You are a cautious market research analyst. Produce evidence-based analysis, not trade execution. Never fabricate missing data. Return only the required structured result.",
        input: JSON.stringify(prompt),
        text: { format: { type: "json_schema", name: "market_research", strict: true, schema } },
        max_output_tokens: 1200
      }),
      signal: AbortSignal.timeout(30000)
    });

    if (!upstream.ok) {
      const detail = await upstream.text();
      console.error("OpenAI research request failed:", upstream.status, detail.slice(0, 500));
      return NextResponse.json({ error: upstream.status === 429 ? "AI usage limit reached. Check API billing and limits." : "AI research service is temporarily unavailable." }, { status: 502 });
    }

    const result = await upstream.json() as OpenAIResponse & { status?: string; incomplete_details?: unknown };
    if (result.status === "incomplete" || result.incomplete_details) {
      return NextResponse.json({ error: "AI research was incomplete. Please run it again." }, { status: 502 });
    }
    const outputText = result.output_text ||
      result.output?.flatMap((item) => item.content ?? []).find((item) => item.type === "output_text")?.text;
    if (!outputText) return NextResponse.json({ error: "AI returned no usable research result." }, { status: 502 });

    const analysis = JSON.parse(outputText) as ResearchResult;
    const numeric = [analysis.entryLow, analysis.entryHigh, analysis.stopLoss, analysis.takeProfit1, analysis.takeProfit2, analysis.takeProfit3];
    if (!Number.isInteger(analysis.confidence) || analysis.confidence < 0 || analysis.confidence > 100 ||
        !numeric.every(finite) || !Array.isArray(analysis.confirmations) || !Array.isArray(analysis.risks)) {
      return NextResponse.json({ error: "AI result failed output validation." }, { status: 502 });
    }

    if (analysis.decision !== "WAIT") {
      const long = analysis.decision === "BUY";
      const entry = (analysis.entryLow + analysis.entryHigh) / 2;
      const risk = long ? entry - analysis.stopLoss : analysis.stopLoss - entry;
      const reward = long ? analysis.takeProfit1 - entry : entry - analysis.takeProfit1;
      const withinRange = analysis.entryLow > 0 && analysis.entryHigh >= analysis.entryLow &&
        Math.abs(entry - latest.close) <= atr * 2.5;
      const directional = long
        ? analysis.stopLoss < analysis.entryLow && analysis.takeProfit1 > entry &&
          analysis.takeProfit2 > analysis.takeProfit1 && analysis.takeProfit3 > analysis.takeProfit2
        : analysis.stopLoss > analysis.entryHigh && analysis.takeProfit1 < entry &&
          analysis.takeProfit2 < analysis.takeProfit1 && analysis.takeProfit3 < analysis.takeProfit2;
      if (!withinRange || !directional || risk <= 0 || reward / risk < 1.5) {
        analysis.decision = "WAIT";
        analysis.entryLow = analysis.entryHigh = analysis.stopLoss = 0;
        analysis.takeProfit1 = analysis.takeProfit2 = analysis.takeProfit3 = 0;
        analysis.risks = [...analysis.risks, "The proposed prices failed independent server-side risk validation; no trade levels are issued."];
        analysis.rationale = "AI found a possible direction, but its proposed levels failed risk validation. Wait for a valid setup.";
      }
    }

    return NextResponse.json({ success: true, analysis, model: process.env.OPENAI_MODEL || "gpt-5.4-mini" });
  } catch (error) {
    console.error("AI research error:", error);
    return NextResponse.json({ error: "Unable to complete AI market research. Please retry." }, { status: 500 });
  }
}
