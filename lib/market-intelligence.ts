import type { ConfluenceAnalysis } from "./confluence";

export type MarketBias = "BULLISH" | "BEARISH" | "NEUTRAL";

export type MarketIntelligence = {
  status: "READY" | "INSUFFICIENT_DATA";
  bias: MarketBias;
  action: "BUY_BIAS" | "SELL_BIAS" | "WAIT";
  strength: "STRONG" | "MODERATE" | "WEAK" | "UNAVAILABLE";
  bullishEvidence: string[];
  bearishEvidence: string[];
  warnings: string[];
  explanation: string;
};

function unavailable(): MarketIntelligence {
  return {
    status: "INSUFFICIENT_DATA",
    bias: "NEUTRAL",
    action: "WAIT",
    strength: "UNAVAILABLE",
    bullishEvidence: [],
    bearishEvidence: [],
    warnings: ["Independent evidence confluence is unavailable."],
    explanation: "Market intelligence is unavailable. Wait for valid confluence analysis.",
  };
}

/**
 * Market Intelligence is a presentation layer over the single confluence engine.
 * It must not independently rescore indicators or create a second, conflicting bias.
 */
export function analyzeMarket(input: {
  confluence: ConfluenceAnalysis;
}): MarketIntelligence {
  const { confluence } = input;
  if (!confluence || confluence.status !== "READY") {
    return unavailable();
  }

  return {
    status: "READY",
    bias: confluence.bias,
    action: confluence.action,
    strength: confluence.strength,
    bullishEvidence: confluence.categories
      .filter((category) => category.direction === "BULLISH")
      .map((category) => `${category.name}: ${category.detail}`),
    bearishEvidence: confluence.categories
      .filter((category) => category.direction === "BEARISH")
      .map((category) => `${category.name}: ${category.detail}`),
    warnings: [...confluence.warnings],
    explanation: confluence.explanation,
  };
}
