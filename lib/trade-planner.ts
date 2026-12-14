import type { Candle, IndicatorResult } from "./indicators";
import type { SMCAnalysis } from "./smc";
import type { FibonacciAnalysis } from "./fibonacci";
import type { ConfluenceAnalysis } from "./confluence";
import type { MultiTimeframeAnalysis } from "./multi-timeframe";

export type TradePlanStatus = "ENTRY_ZONE_ACTIVE" | "WAITING_FOR_ENTRY" | "NO_VALID_SETUP";
export type PriceZone = { low:number; high:number; source:string };
export type TradePlan = {
  status:TradePlanStatus; direction:"LONG"|"SHORT"|"NONE"; entryZone:PriceZone|null;
  currentPrice:number|null; distanceToEntry:number|null; stopLoss:number|null; stopReason:string;
  targets:Array<{label:"TP1"|"TP2"|"TP3";price:number;rewardRisk:number}>;
  riskReward:number|null; invalidation:string; expiryBars:number; reason:string;
};
const EMPTY:TradePlan={status:"NO_VALID_SETUP",direction:"NONE",entryZone:null,currentPrice:null,
  distanceToEntry:null,stopLoss:null,stopReason:"ATR-based stop unavailable.",targets:[],riskReward:null,
  invalidation:"No active trade plan.",expiryBars:0,reason:"A directional price-action bias and usable entry zone are required."};
const validZone=(low:number,high:number)=>Number.isFinite(low)&&Number.isFinite(high)&&low>0&&high>=low;

/** Price-action planner. MTF is contextual; it does not independently veto a setup. */
export function buildTradePlan(input:{
  candles:Candle[]; indicators:IndicatorResult; smc:SMCAnalysis; fibonacci:FibonacciAnalysis;
  confluence:ConfluenceAnalysis; multiTimeframe?:MultiTimeframeAnalysis|null;
}):TradePlan {
  const {candles,indicators,smc,fibonacci,confluence,multiTimeframe}=input;
  if(!Array.isArray(candles)||candles.length<50||indicators.status!=="READY"||smc.status!=="READY"||
     confluence.status!=="READY"||(confluence.action!=="BUY_BIAS"&&confluence.action!=="SELL_BIAS"))
    return {...EMPTY,reason:"Price-action evidence is not yet directional. Wait for a clearer structure or zone reaction."};
  const latest=candles.at(-1),atr=indicators.atr14;
  if(!latest||!Number.isFinite(latest.close)||latest.close<=0||typeof atr!=="number"||!Number.isFinite(atr)||atr<=0)
    return {...EMPTY,reason:"Current price or ATR is unavailable."};
  const bullish=confluence.action==="BUY_BIAS",direction=bullish?"LONG":"SHORT",price=latest.close;
  const tolerance=atr*0.2;
  const candidates:PriceZone[]=[];
  for(const z of smc.orderBlocks) if(!z.mitigated&&(bullish?z.direction==="BULLISH":z.direction==="BEARISH")&&validZone(z.low,z.high))
    candidates.push({low:z.low,high:z.high,source:"Unmitigated order block"});
  for(const z of smc.fairValueGaps) if(!z.mitigated&&(bullish?z.direction==="BULLISH":z.direction==="BEARISH")&&validZone(z.bottom,z.top))
    candidates.push({low:z.bottom,high:z.top,source:"Unmitigated fair value gap"});
  if(fibonacci.status==="READY"&&fibonacci.retracementStatus==="RETRACING"&&fibonacci.direction===confluence.bias&&fibonacci.nearestLevel&&Number.isFinite(fibonacci.nearestLevel.price))
    candidates.push({low:fibonacci.nearestLevel.price-tolerance,high:fibonacci.nearestLevel.price+tolerance,source:`Fibonacci ${fibonacci.nearestLevel.label} retracement`});
  const eligible=candidates.filter(z=>{
    const center=(z.low+z.high)/2;
    return bullish?center<=price+atr*0.5:center>=price-atr*0.5;
  }).sort((a,b)=>Math.abs(price-(a.low+a.high)/2)-Math.abs(price-(b.low+b.high)/2));
  const zone=eligible[0];
  if(!zone)return {...EMPTY,direction,currentPrice:price,reason:"No nearby unmitigated supply/demand or Fibonacci zone is available. Wait for a pullback or retest."};
  const entry=(zone.low+zone.high)/2,distanceToEntry=Math.abs(price-entry);
  const risk=atr*1.5,stopLoss=bullish?entry-risk:entry+risk;
  const swingTargets=(bullish?smc.swingHighs:smc.swingLows)
    .filter(level=>Number.isFinite(level)&&(bullish?level>entry:level<entry))
    .sort((a,b)=>bullish?a-b:b-a);
  const targetPrices:number[]=[];
  const firstStructural=swingTargets.find(level=>Math.abs(level-entry)>=risk*1.5);
  targetPrices.push(firstStructural??(bullish?entry+risk*2:entry-risk*2));
  for(const level of swingTargets) {
    if(targetPrices.length>=3)break;
    const distance=Math.abs(level-entry), previousDistance=Math.abs(targetPrices[targetPrices.length-1]-entry);
    if(distance>previousDistance+atr*0.2)targetPrices.push(level);
  }
  while(targetPrices.length<3) {
    const multiple=targetPrices.length===1?2.5:3;
    targetPrices.push(bullish?entry+risk*multiple:entry-risk*multiple);
  }
  targetPrices.sort((a,b)=>bullish?a-b:b-a);
  const targets=targetPrices.slice(0,3).map((target,index)=>({label:(["TP1","TP2","TP3"] as const)[index],price:target,rewardRisk:Math.abs(target-entry)/risk}));
  const inside=price>=zone.low&&price<=zone.high;
  const mtfAge=multiTimeframe?Date.now()-multiTimeframe.generatedAt:Infinity;
  const mtfFresh=Number.isFinite(mtfAge)&&mtfAge>=0&&mtfAge<=120000;
  const mtfNote=!multiTimeframe?" No fresh multi-timeframe scan supplied.":!mtfFresh?" Multi-timeframe scan is stale.":multiTimeframe.phase==="CONFLICT"?" Timeframes conflict; confidence should be reduced.":"";
  return {
    status:inside?"ENTRY_ZONE_ACTIVE":"WAITING_FOR_ENTRY",direction,entryZone:zone,currentPrice:price,
    distanceToEntry,stopLoss,stopReason:"Default volatility stop: 1.5 × ATR from the proposed entry.",
    targets,riskReward:targets[0].rewardRisk,
    invalidation:bullish?`A move below ${stopLoss.toFixed(2)} invalidates this long idea.`:`A move above ${stopLoss.toFixed(2)} invalidates this short idea.`,
    expiryBars:12,
    reason:(inside?"Price is inside the proposed research zone; wait for a completed-candle reaction.":"Price has not returned to the proposed zone; do not chase.")+` TP1 is planned at approximately ${targets[0].rewardRisk.toFixed(2)}R.`+mtfNote+" Analysis only; no order is placed."
  };
}
