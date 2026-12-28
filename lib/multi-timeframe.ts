import type { MarketIntelligence } from "./market-intelligence";
import type { ConfluenceAnalysis } from "./confluence";

export type ResearchTimeframe = "W1" | "D1" | "H4" | "H1" | "M30" | "M15" | "M5";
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
  phase: "ALIGNED" | "WAITING_FOR_TRIGGER" | "CONFLICT" | "INSUFFICIENT_DATA";
  anchorTimeframe: "W1" | "D1" | null;
  higherTimeframeAgreement: number;
  setupTimeframeAgreement: number;
  triggerConfirmed: boolean;
  path: string[];
  conflicts: string[];
  rows: Array<{
    timeframe: ResearchTimeframe;
    role: "ANCHOR" | "CONTEXT" | "SETUP" | "TRIGGER";
    direction: Direction;
    confirmed: boolean;
    reason: string;
  }>;
  warnings: string[];
  explanation: string;
};

const HIERARCHY: ResearchTimeframe[] = ["W1", "D1", "H4", "H1", "M30", "M15", "M5"];
const ROLE: Record<ResearchTimeframe, "ANCHOR" | "CONTEXT" | "SETUP" | "TRIGGER"> = {
  W1: "ANCHOR", D1: "CONTEXT", H4: "CONTEXT", H1: "CONTEXT",
  M30: "SETUP", M15: "SETUP", M5: "TRIGGER",
};

function confirmedDirection(research: TimeframeResearch | undefined): Direction {
  if (!research || research.intelligence.status !== "READY" ||
      research.confluence.status !== "READY") return "NEUTRAL";
  const action = research.confluence.action;
  return action === "BUY_BIAS" ? "BULLISH" :
    action === "SELL_BIAS" ? "BEARISH" : "NEUTRAL";
}

/**
 * Every timeframe keeps its own independent reading. The top-down path is a
 * permission layer: neutral/unavailable steps are skipped, opposing directional
 * readings are conflicts, and the M5 trigger must agree before a final bias.
 */
export function analyzeMultiTimeframe(input: TimeframeResearch[]): MultiTimeframeAnalysis {
  const byTimeframe = new Map(input.map(item => [item.timeframe, item]));
  const duplicates = input.map(item => item.timeframe)
    .filter((timeframe, index, all) => all.indexOf(timeframe) !== index);

  const rows = HIERARCHY.map(timeframe => {
    const research = byTimeframe.get(timeframe);
    const direction = confirmedDirection(research);
    return {
      timeframe, role: ROLE[timeframe], direction,
      confirmed: direction !== "NEUTRAL",
      reason: !research ? "No fresh data; independent reading unavailable." :
        research.intelligence.status !== "READY" || research.confluence.status !== "READY"
          ? "Fresh independent reading unavailable; skipped in the hierarchy."
          : direction !== "NEUTRAL" ? "Independent timeframe direction confirmed."
          : "Neutral local reading; retained as neutral context, not a failure.",
    };
  });

  const warnings: string[] = [];
  if (duplicates.length) warnings.push(`Duplicate timeframe data: ${[...new Set(duplicates)].join(", ")}.`);

  const weekly = rows.find(row => row.timeframe === "W1")!;
  const daily = rows.find(row => row.timeframe === "D1")!;
  const anchor = weekly.direction !== "NEUTRAL" ? weekly : daily.direction !== "NEUTRAL" ? daily : null;
  const anchorTimeframe = anchor?.timeframe === "W1" ? "W1" : anchor ? "D1" : null;
  const bias: Direction = anchor?.direction ?? "NEUTRAL";

  const path: string[] = [];
  const conflicts: string[] = [];
  if (anchor) {
    let reachedAnchor = false;
    for (const row of rows) {
      if (row.timeframe === anchor.timeframe) reachedAnchor = true;
      if (!reachedAnchor || row.direction === "NEUTRAL") continue;
      path.push(row.timeframe);
      if (row.direction !== bias) conflicts.push(`${row.timeframe} opposes ${anchor.timeframe}`);
    }
  }

  const setupRows = rows.filter(row => row.role === "SETUP");
  const setupTimeframeAgreement = setupRows.filter(row => row.direction === bias && bias !== "NEUTRAL").length;
  const higherTimeframeAgreement = rows.filter(row =>
    (row.role === "ANCHOR" || row.role === "CONTEXT") && row.direction === bias && bias !== "NEUTRAL"
  ).length;
  const trigger = rows.find(row => row.timeframe === "M5")!;
  const triggerConfirmed = bias !== "NEUTRAL" && trigger.direction === bias;
  const incomplete = duplicates.length > 0;

  if (!anchor) warnings.push("W1 and D1 have no confirmed directional anchor; local timeframe readings remain available independently.");
  if (conflicts.length) warnings.push(`Top-down conflict: ${conflicts.join("; ")}. Wait for the lower timeframe to resolve.`);
  if (!triggerConfirmed) warnings.push("M5 has not confirmed the higher-timeframe direction; wait for an entry trigger.");
  if (anchorTimeframe === "D1") warnings.push("W1 is neutral or unavailable; D1 is being used as the directional anchor.");

  const decision = !incomplete && anchor && conflicts.length === 0 && triggerConfirmed
    ? bias === "BULLISH" ? "BUY_BIAS" : "SELL_BIAS" : "WAIT";
  const phase: MultiTimeframeAnalysis["phase"] = !anchor ? "INSUFFICIENT_DATA" :
    conflicts.length ? "CONFLICT" : !triggerConfirmed ? "WAITING_FOR_TRIGGER" : "ALIGNED";

  return {
    generatedAt: Date.now(), status: incomplete ? "INCOMPLETE" : "READY",
    bias, decision, phase, anchorTimeframe, higherTimeframeAgreement,
    setupTimeframeAgreement, triggerConfirmed: triggerConfirmed && conflicts.length === 0,
    path, conflicts, rows, warnings,
    explanation: decision === "WAIT"
      ? conflicts.length
        ? "The higher-timeframe direction is available, but a lower timeframe opposes it. Keep the independent readings visible and wait for resolution."
        : "Independent timeframe readings are available where data is fresh. The entry trigger has not yet confirmed the higher-timeframe direction."
      : `${bias} direction is anchored by ${anchorTimeframe} and confirmed by the M5 trigger along the sequential top-down path. Research only; no orders are placed.`,
  };
}
