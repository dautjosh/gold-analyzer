import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";
const source=readFileSync(new URL("../lib/confluence.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const sandbox={exports:{},module:{exports:{}}}; sandbox.module.exports=sandbox.exports; runInContext(compiled,createContext(sandbox));
const {analyzeConfluence}=sandbox.module.exports;
const fib={status:"INSUFFICIENT_DATA",direction:"UNKNOWN",retracementStatus:"UNAVAILABLE",retracementDepth:null,swingLow:null,swingHigh:null,currentPrice:null,levels:[],nearestLevel:null,distanceToNearest:null,message:"Unavailable"};
function base(){
 const start=1700000000,candles=Array.from({length:50},(_,i)=>({time:start+i*300,open:2650,high:2651,low:2649,close:2650.2,volume:null}));
 candles[48]={...candles[48],open:2651,high:2651.2,low:2649.5,close:2649.8};
 candles[49]={...candles[49],open:2649.7,high:2652,low:2649.6,close:2651.5};
 return {candles,indicators:{status:"READY",ema20:null,ema50:null,ema200:null,rsi14:null,macd:null,macdSignal:null,macdHistogram:null,atr14:1,adx14:null},
 smc:{status:"READY",trend:"UNKNOWN",structure:[],fairValueGaps:[],liquiditySweeps:[],orderBlocks:[],swingHighs:[],swingLows:[]},
 fibonacci:fib,currentTime:start+49*300+60,timeframe:"M5"};
}
test("a liquidity sweep alone is context and does not create a directional bias",()=>{
 const input=base(); input.candles[48]={...input.candles[48],open:2650,high:2650.3,low:2649.8,close:2650.1}; input.candles[49]={...input.candles[49],open:2650,high:2650.3,low:2649.8,close:2650.1}; input.smc.liquiditySweeps=[{direction:"BULLISH",level:2650,time:input.currentTime-60,wick:2650.4}];
 const result=analyzeConfluence(input);
 assert.equal(result.categories.find(c=>c.name==="Liquidity")?.direction,"BULLISH");
 assert.equal(result.bullishCategories,1); assert.equal(result.action,"WAIT");
});
test("two independent price-action confirmations produce moderate bias, not an entry order",()=>{
 const input=base();
 input.smc.orderBlocks=[{direction:"BULLISH",low:2650.8,high:2651.8,time:input.currentTime-300,mitigated:false}];
 const result=analyzeConfluence(input);
 assert.equal(result.bias,"BULLISH"); assert.equal(result.action,"BUY_BIAS");
 assert.equal(result.strength,"MODERATE"); assert.equal(result.confirmedCategories,2);
 assert.match(result.explanation,/not an automatic entry/i);
});
