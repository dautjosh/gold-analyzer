import type { Candle } from "./indicators";
import type { SMCAnalysis } from "./smc";
import type { FibonacciAnalysis } from "./fibonacci";
export type StrategyName="TREND_PULLBACK"|"LIQUIDITY_SWEEP_REVERSAL"|"BREAKOUT_RETEST"|"RANGE_BOUNDARY_REVERSAL"|"VOLATILITY_EXPANSION"|"WAIT_FOR_CONFIRMATION";
export type PatternEvidence={name:string;direction:"BULLISH"|"BEARISH"|"NEUTRAL";confidence:"LOW"|"MODERATE";detail:string;time:number};
export type StrategySelection={selected:StrategyName;candidates:Array<{name:StrategyName;score:number;reasons:string[]}>;patterns:PatternEvidence[];regime:string;explanation:string};
const valid=(c:Candle)=>[c.time,c.open,c.high,c.low,c.close].every(Number.isFinite)&&c.time>0&&c.low>0&&c.high>=Math.max(c.open,c.close,c.low)&&c.low<=Math.min(c.open,c.close);
const median=(v:number[])=>{const a=[...v].sort((x,y)=>x-y),m=Math.floor(a.length/2);return !a.length?0:a.length%2?a[m]:(a[m-1]+a[m])/2};
export function detectPricePatterns(c:Candle[],atr:number):PatternEvidence[]{
 if(!Array.isArray(c)||c.length<10||!Number.isFinite(atr)||atr<=0||!c.slice(-30).every(valid))return [];
 const out:PatternEvidence[]=[],x=c.at(-1)!,p=c.at(-2)!,r=x.high-x.low,b=Math.abs(x.close-x.open);
 const add=(name:string,direction:"BULLISH"|"BEARISH"|"NEUTRAL",confidence:"LOW"|"MODERATE",detail:string)=>out.push({name,direction,confidence,detail,time:x.time});
 if(r>0){
 if(p.close<p.open&&x.close>x.open&&x.open<=p.close&&x.close>=p.open)add("BULLISH_ENGULFING","BULLISH","MODERATE","Completed bullish body engulfs the previous bearish body.");
 if(p.close>p.open&&x.close<x.open&&x.open>=p.close&&x.close<=p.open)add("BEARISH_ENGULFING","BEARISH","MODERATE","Completed bearish body engulfs the previous bullish body.");
 const lw=Math.min(x.open,x.close)-x.low,uw=x.high-Math.max(x.open,x.close);
 if(lw>=Math.max(b,atr*.12)*1.8&&x.close>x.open&&x.close>=x.low+r*.65)add("BULLISH_PIN_BAR","BULLISH","LOW","Long lower wick and bullish close; confirmation still required.");
 if(uw>=Math.max(b,atr*.12)*1.8&&x.close<x.open&&x.close<=x.low+r*.35)add("BEARISH_PIN_BAR","BEARISH","LOW","Long upper wick and bearish close; confirmation still required.");
 }
 if(x.high<p.high&&x.low>p.low)add("INSIDE_BAR","NEUTRAL","LOW","Candle is inside the previous candle; wait for a break.");
 const w=c.slice(-21,-1),hi=Math.max(...w.map(z=>z.high)),lo=Math.min(...w.map(z=>z.low));
 if(x.close>hi+atr*.05)add("RANGE_BREAKOUT_UP","BULLISH","MODERATE","Completed close above prior 20-bar range; retest preferred.");
 if(x.close<lo-atr*.05)add("RANGE_BREAKOUT_DOWN","BEARISH","MODERATE","Completed close below prior 20-bar range; retest preferred.");
 const q=c.slice(-60,-3);
 const troughs=q.map((z,i)=>({i,price:z.low})).filter(v=>v.i>0&&v.i<q.length-1&&v.price<=q[v.i-1].low&&v.price<=q[v.i+1].low);
 const peaks=q.map((z,i)=>({i,price:z.high})).filter(v=>v.i>0&&v.i<q.length-1&&v.price>=q[v.i-1].high&&v.price>=q[v.i+1].high);
 const bottomPair=troughs.length>=2?troughs.slice(-2):[];
 if(bottomPair.length===2&&bottomPair[1].i-bottomPair[0].i>=3&&Math.abs(bottomPair[0].price-bottomPair[1].price)<=atr*.25){
   const neckline=Math.max(...q.slice(bottomPair[0].i,bottomPair[1].i+1).map(z=>z.high));
   if(x.close>neckline+atr*.05)add("DOUBLE_BOTTOM","BULLISH","MODERATE","Two similar swing lows with a completed close above the intervening neckline.");
 }
 const topPair=peaks.length>=2?peaks.slice(-2):[];
 if(topPair.length===2&&topPair[1].i-topPair[0].i>=3&&Math.abs(topPair[0].price-topPair[1].price)<=atr*.25){
   const neckline=Math.min(...q.slice(topPair[0].i,topPair[1].i+1).map(z=>z.low));
   if(x.close<neckline-atr*.05)add("DOUBLE_TOP","BEARISH","MODERATE","Two similar swing highs with a completed close below the intervening neckline.");
 }
 return out.slice(0,8);
}
export function selectAdaptiveStrategy(i:{candles:Candle[];atr:number;smc:SMCAnalysis;fibonacci:FibonacciAnalysis;regime:string;maxSignalAgeSeconds?:number}):StrategySelection{
 const {candles,atr,smc,fibonacci,regime}=i,maxAge=i.maxSignalAgeSeconds??21600,empty=(s:string):StrategySelection=>({selected:"WAIT_FOR_CONFIRMATION",candidates:[],patterns:[],regime,explanation:s});
 if(!Array.isArray(candles)||candles.length<50||!candles.slice(-50).every(valid)||!Number.isFinite(atr)||atr<=0||smc.status!=="READY")return empty("Insufficient valid candles, ATR or structure data.");
 const x=candles.at(-1)!,patterns=detectPricePatterns(candles,atr),sweep=smc.liquiditySweeps.at(-1);
 const freshSweep=!!sweep&&x.time>=sweep.time&&x.time-sweep.time<=maxAge;
 const zones=[...smc.orderBlocks.filter(z=>!z.mitigated),...smc.fairValueGaps.filter(z=>!z.mitigated)];
 const near=zones.some(z=>x.close>=("low"in z?z.low:z.bottom)-atr*.35&&x.close<=("high"in z?z.high:z.top)+atr*.35);
 const structure=smc.structure.at(-1),freshStructure=!!structure&&x.time>=structure.time&&x.time-structure.time<=maxAge;
 const c:Array<{name:StrategyName;score:number;reasons:string[]}>=[],add=(name:StrategyName,score:number,...reasons:string[])=>c.push({name,score,reasons});
 if(freshStructure&&structure&&near&&structure.direction===smc.trend)add("TREND_PULLBACK",65,"Recent structure break agrees with swing trend.","Price is near an active order block or fair-value gap.");
 if(freshSweep&&sweep&&patterns.some(p=>p.direction===sweep.direction))add("LIQUIDITY_SWEEP_REVERSAL",75,"Liquidity sweep has same-direction candle confirmation.");
 if(patterns.some(p=>p.name==="RANGE_BREAKOUT_UP"||p.name==="RANGE_BREAKOUT_DOWN"))add("BREAKOUT_RETEST",55,"Completed candle broke recent range; wait for retest.");
 if(smc.trend==="RANGING"&&near)add("RANGE_BOUNDARY_REVERSAL",60,"Ranging structure and price interacting with an active zone.");
 const typical=median(candles.slice(-21,-1).map(z=>z.high-z.low));
 if(typical>0&&x.high-x.low>=typical*2.2&&patterns.some(p=>p.name.startsWith("RANGE_BREAKOUT")))add("VOLATILITY_EXPANSION",50,"Range expansion with a completed breakout; avoid chasing.");
 if(fibonacci.status==="READY"&&fibonacci.retracementStatus==="RETRACING"&&fibonacci.distanceToNearest!==null&&fibonacci.distanceToNearest<=atr*.4&&near)add("TREND_PULLBACK",70,"Fibonacci retracement overlaps an active supply/demand zone.");
 c.sort((a,b)=>b.score-a.score);const selected=c[0]&&c[0].score>=50?c[0].name:"WAIT_FOR_CONFIRMATION";
 return {selected,candidates:c.slice(0,5),patterns,regime,explanation:selected==="WAIT_FOR_CONFIRMATION"?"No strategy has enough observable evidence. Wait for a completed-candle trigger or clearer zone interaction.":selected.replaceAll("_"," ")+" is the strongest heuristic candidate; backtesting is required before reliance."};
}