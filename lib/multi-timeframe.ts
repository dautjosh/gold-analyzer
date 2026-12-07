import type { MarketIntelligence } from "./market-intelligence";
import type { ConfluenceAnalysis } from "./confluence";

export type ResearchTimeframe = "M5" | "M15" | "M30" | "H1" | "H4" | "D1";
export type Direction = "BULLISH" | "BEARISH" | "NEUTRAL";

export type TimeframeResearch = {
  timeframe: ResearchTimeframe;
  intelligence: MarketIntelligence;
  confluence: ConfluenceAnalysis;
};

export type MultiTimeframeAnalysis = {
  generatedAt: number;
  status: "READY" | "INCOMPLETE";
  bias: Direction;
  decision: "BUY_BIAS" | "SELL_BIAS" | "WAIT";
  phase: "ALIGNED" | "WAITING_FOR_SETUP" | "WAITING_FOR_TRIGGER" | "CONFLICT" | "INSUFFICIENT_DATA";
  higherTimeframeAgreement: number;
  setupTimeframeAgreement: number;
  triggerConfirmed: boolean;
  rows: Array<{
    timeframe: ResearchTimeframe;
    role: "MACRO" | "SETUP" | "TRIGGER";
    direction: Direction;
    confirmed: boolean;
    reason: string;
  }>;
  warnings: string[];
  explanation: string;
};

const REQUIRED: ResearchTimeframe[] = ["D1", "H4", "H1", "M30", "M15", "M5"];
const ROLE: Record<ResearchTimeframe, "MACRO" | "SETUP" | "TRIGGER"> = {
  D1: "MACRO",
  H4: "MACRO",
  H1: "MACRO",
  M30: "SETUP",
  M15: "SETUP",
  M5: "TRIGGER",
};

function confirmedDirection(research: TimeframeResearch | undefined): Direction {
  if (!research ||
      research.intelligence.status !== "READY" ||
      research.confluence.status !== "READY") return "NEUTRAL";

  const intelligenceAction = research.intelligence.action;
  const confluenceAction = research.confluence.action;
  const intelligenceDirection: Direction =
    intelligenceAction === "BUY_BIAS" ? "BULLISH" :
    intelligenceAction === "SELL_BIAS" ? "BEARISH" : "NEUTRAL";
  const confluenceDirection: Direction =
    confluenceAction === "BUY_BIAS" ? "BULLISH" :
    confluenceAction === "SELL_BIAS" ? "BEARISH" : "NEUTRAL";

  // Both independent engines must qualify the same direction.
  return intelligenceDirection !== "NEUTRAL" &&
    intelligenceDirection === confluenceDirection
      ? intelligenceDirection
      : "NEUTRAL";
}

export function analyzeMultiTimeframe(
  input: TimeframeResearch[]
): MultiTimeframeAnalysis {
  const byTimeframe = new Map(input.map(item => [item.timeframe, item]));
  const duplicates = input
    .map(item => item.timeframe)
    .filter((timeframe, index, all) => all.indexOf(timeframe) !== index);
  const missing = REQUIRED.filter(timeframe => !byTimeframe.has(timeframe));
  const rows = REQUIRED.map(timeframe => {
    const research = byTimeframe.get(timeframe);
    const direction = confirmedDirection(research);
    return {
      timeframe,
      role: ROLE[timeframe],
      direction,
      confirmed: direction !== "NEUTRAL",
      reason: !research
        ? "No timeframe data returned."
        : research.intelligence.status !== "READY" || research.confluence.status !== "READY"
          ? "Indicator or confluence calculation is unavailable."
          : direction !== "NEUTRAL"
            ? "Market intelligence and confluence agree."
            : `Not aligned: ${(research.confluence.categories ?? []).filter(category => category.direction === "NEUTRAL").map(category => category.name).join(", ") || "independent engines disagree"} neutral; ${research.confluence.confirmedCategories}/5 categories confirmed. ${research.confluence.explanation}`,
    };
  });

  const warnings: string[] = [];
  if (missing.length) warnings.push(`Missing timeframe data: ${missing.join(", ")}.`);
  if (duplicates.length) warnings.push(`Duplicate timeframe data: ${[...new Set(duplicates)].join(", ")}.`);

  const macro = rows.filter(row => row.role === "MACRO");
  const setup = rows.filter(row => row.role === "SETUP");
  const trigger = rows.find(row => row.role === "TRIGGER");

  const bullishMacro = macro.filter(row => row.direction === "BULLISH").length;
  const bearishMacro = macro.filter(row => row.direction === "BEARISH").length;
  const higherTimeframeAgreement = Math.max(bullishMacro, bearishMacro);
  const macroBias: Direction =
    bullishMacro > bearishMacro ? "BULLISH" :
    bearishMacro > bullishMacro ? "BEARISH" : "NEUTRAL";

  const bullishSetup = setup.filter(row => row.direction === "BULLISH").length;
  const bearishSetup = setup.filter(row => row.direction === "BEARISH").length;
  const setupTimeframeAgreement = Math.max(bullishSetup, bearishSetup);
  const setupBias: Direction =
    bullishSetup > bearishSetup ? "BULLISH" :
    bearishSetup > bullishSetup ? "BEARISH" : "NEUTRAL";

  const triggerConfirmed = !!trigger && trigger.direction !== "NEUTRAL";
  const complete = missing.length === 0 && duplicates.length === 0;

  if (!complete) {
    warnings.push("A complete six-timeframe assessment is required; no directional conclusion is issued.");
  }
  if (bullishMacro > 0 && bearishMacro > 0) {
    warnings.push("Higher timeframes contain opposing qualified directions.");
  }
  if (macroBias === "NEUTRAL" || higherTimeframeAgreement < 2) {
    warnings.push("At least two of D1, H4 and H1 must independently confirm the same direction.");
  }
  if (setupBias !== "NEUTRAL" && macroBias !== "NEUTRAL" && setupBias !== macroBias) {
    warnings.push("M30/M15 setup direction conflicts with the higher-timeframe bias.");
  }
  if (setupTimeframeAgreement < 1 || setupBias === "NEUTRAL") {
    warnings.push("At least one of M30 or M15 must confirm the higher-timeframe direction.");
  }
  if (!triggerConfirmed || trigger?.direction !== macroBias) {
    warnings.push("M5 has not confirmed the higher-timeframe direction; wait for entry timing.");
  }

  const macroConflict = bullishMacro > 0 && bearishMacro > 0;
  const setupConflict = setupBias !== "NEUTRAL" && macroBias !== "NEUTRAL" && setupBias !== macroBias;
  const aligned =
    complete &&
    macroBias !== "NEUTRAL" &&
    higherTimeframeAgreement >= 2 &&
    !macroConflict &&
    !setupConflict &&
    setupBias === macroBias &&
    setupTimeframeAgreement >= 1;

  const decision = aligned && triggerConfirmed && trigger?.direction === macroBias
    ? macroBias === "BULLISH" ? "BUY_BIAS" : "SELL_BIAS"
    : "WAIT";

  const phase: MultiTimeframeAnalysis["phase"] =
    !complete ? "INSUFFICIENT_DATA" :
    macroConflict || setupConflict ? "CONFLICT" :
    !aligned ? "WAITING_FOR_SETUP" :
    !triggerConfirmed || trigger?.direction !== macroBias ? "WAITING_FOR_TRIGGER" :
    "ALIGNED";

  return {
    generatedAt: Date.now(),
    status: complete ? "READY" : "INCOMPLETE",
    bias: aligned ? macroBias : "NEUTRAL",
    decision,
    phase,
    higherTimeframeAgreement,
    setupTimeframeAgreement,
    triggerConfirmed: triggerConfirmed && trigger?.direction === macroBias,
    rows,
    warnings,
    explanation: decision === "WAIT"
      ? "The six-timeframe evidence is incomplete or not fully aligned. No entry bias is issued; wait for the missing confirmation."
      : `${macroBias} direction is independently confirmed by higher, setup and entry timeframes. This remains research guidance, not an execution instruction.`,
  };
}
