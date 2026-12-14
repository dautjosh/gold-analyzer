import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";
const source=readFileSync(new URL("../lib/strategy-selector.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const sandbox={exports:{},module:{exports:{}}};sandbox.module.exports=sandbox.exports;runInContext(compiled,createContext(sandbox));
const {detectPricePatterns,selectAdaptiveStrategy}=sandbox.module.exports;
const fib={status:"INSUFFICIENT_DATA",direction:"UNKNOWN",retracementStatus:"UNAVAILABLE",nearestLevel:null,distanceToNearest:null};
const smc={status:"READY",trend:"RANGING",structure:[],fairValueGaps:[],liquiditySweeps:[],orderBlocks:[],swingHighs:[],swingLows:[]};
function candles(){return Array.from({length:50},(_,i)=>({time:1700000000+i*300,open:100,high:100.5,low:99.5,close:100,volume:null}));}
test("pattern engine identifies a completed bullish engulfing candle",()=>{
 const c=candles();c[48]={...c[48],open:100.4,high:100.6,low:99.7,close:99.8};c[49]={...c[49],open:99.7,high:100.7,low:99.6,close:100.5};
 const found=detectPricePatterns(c,1);
 assert.ok(found.some(p=>p.name==="BULLISH_ENGULFING"&&p.direction==="BULLISH"));
});
test("strategy selector chooses breakout retest after a completed range break",()=>{
 const c=candles();c[49]={...c[49],open:100.2,high:103,low:100.1,close:102.5};
 const result=selectAdaptiveStrategy({candles:c,atr:1,smc,fibonacci:fib,regime:"RANGE"});
 assert.equal(result.selected,"BREAKOUT_RETEST");
 assert.ok(result.patterns.some(p=>p.name==="RANGE_BREAKOUT_UP"));
});
test("strategy selector waits when there is no qualifying evidence",()=>{
 const result=selectAdaptiveStrategy({candles:candles(),atr:1,smc,fibonacci:fib,regime:"UNCLEAR"});
 assert.equal(result.selected,"WAIT_FOR_CONFIRMATION");
});
test("strategy selector refuses malformed or insufficient candle data",()=>{
 const result=selectAdaptiveStrategy({candles:candles().slice(0,20),atr:1,smc,fibonacci:fib,regime:"RANGE"});
 assert.equal(result.selected,"WAIT_FOR_CONFIRMATION");
});
