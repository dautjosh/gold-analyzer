export type RegimeCandle = { open:number; high:number; low:number; close:number };
export type MarketRegime = {
  label:"TRENDING_BULLISH"|"TRENDING_BEARISH"|"RANGE"|"HIGH_VOLATILITY"|"TRANSITION"|"UNCLEAR";
  confidence:"LOW"|"MODERATE";
  evidence:string[];
  allowedStrategies:string[];
  blockedReasons:string[];
  summary:string;
};
function median(values:number[]):number {
  if(!values.length) return 0;
  const sorted=[...values].sort((a,b)=>a-b), mid=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
}
/** Descriptive price-action regime; never blocks a setup by itself. */
export function detectMarketRegime(input:{candles:RegimeCandle[];indicators:{atr14:number}}):MarketRegime {
  const {candles,indicators}=input;
  const unclear=(reason:string):MarketRegime=>({label:"UNCLEAR",confidence:"LOW",evidence:[reason],
    allowedStrategies:["WAIT_FOR_MORE_DATA"],blockedReasons:[],summary:"UNCLEAR — insufficient evidence; wait for clearer price action."});
  if(!Array.isArray(candles)||candles.length<30||!Number.isFinite(indicators?.atr14)||indicators.atr14<=0)
    return unclear("At least 30 valid completed candles and ATR are required.");
  const sample=candles.slice(-30);
  if(!sample.every(c=>[c.open,c.high,c.low,c.close].every(Number.isFinite)&&c.low>0&&c.high>=c.low&&c.high>=Math.max(c.open,c.close)&&c.low<=Math.min(c.open,c.close)))
    return unclear("Candle validation failed.");
  const ranges=sample.map(c=>c.high-c.low), baseline=median(ranges.slice(0,20)), latestRange=ranges.at(-1)??0;
  const first=sample[0],last=sample.at(-1)!;
  const upSwings=sample.slice(-10).filter((c,i,a)=>i>0&&c.high>a[i-1].high&&c.low>a[i-1].low).length;
  const downSwings=sample.slice(-10).filter((c,i,a)=>i>0&&c.high<a[i-1].high&&c.low<a[i-1].low).length;
  const evidence=[`30-bar price change: ${((last.close-first.close)/first.close*100).toFixed(2)}%.`,
    `Recent rising swing steps: ${upSwings}; falling swing steps: ${downSwings}.`];
  if(baseline>0&&latestRange>baseline*2.5) return {label:"HIGH_VOLATILITY",confidence:"MODERATE",evidence:[...evidence,"Latest completed candle is unusually wide versus recent bars."],
    allowedStrategies:["WAIT_FOR_RETEST","VOLATILITY_EXPANSION_AFTER_CONFIRMATION"],blockedReasons:["Avoid chasing the expansion candle."],
    summary:"HIGH VOLATILITY — wait for a calmer retest; this is a caution, not an automatic trade veto."};
  if(upSwings>=4&&last.close>first.close) return {label:"TRENDING_BULLISH",confidence:"MODERATE",evidence,
    allowedStrategies:["TREND_PULLBACK","BREAKOUT_RETEST","LIQUIDITY_SWEEP_REVERSAL"],blockedReasons:[],summary:"TRENDING BULLISH — pullbacks and confirmed retests are worth watching."};
  if(downSwings>=4&&last.close<first.close) return {label:"TRENDING_BEARISH",confidence:"MODERATE",evidence,
    allowedStrategies:["TREND_PULLBACK","BREAKOUT_RETEST","LIQUIDITY_SWEEP_REVERSAL"],blockedReasons:[],summary:"TRENDING BEARISH — rallies and confirmed retests are worth watching."};
  const high=Math.max(...sample.map(c=>c.high)),low=Math.min(...sample.map(c=>c.low));
  if((high-low)<indicators.atr14*8) return {label:"RANGE",confidence:"MODERATE",evidence,
    allowedStrategies:["RANGE_BOUNDARY_REVERSAL","LIQUIDITY_SWEEP_REVERSAL","BREAKOUT_RETEST"],blockedReasons:[],
    summary:"RANGE — focus on range edges; avoid assuming direction in the middle."};
  return {label:"TRANSITION",confidence:"LOW",evidence,allowedStrategies:["TREND_PULLBACK","RANGE_BOUNDARY_REVERSAL","WAIT_FOR_CONFIRMATION"],
    blockedReasons:[],summary:"TRANSITION — wait for price to reveal a cleaner structure."};
}
