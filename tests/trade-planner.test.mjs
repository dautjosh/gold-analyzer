import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";
const source=readFileSync(new URL("../lib/trade-planner.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const sandbox={exports:{},module:{exports:{}}}; sandbox.module.exports=sandbox.exports; runInContext(compiled,createContext(sandbox));
const {buildTradePlan}=sandbox.module.exports;
function makeInput(overrides={}){
 const candles=Array.from({length:50},(_,i)=>({time:1700000000+i*300,open:99.5,high:100.5,low:99,close:100,volume:null}));
 return {candles,indicators:{status:"READY",ema20:null,ema50:null,ema200:null,rsi14:null,macd:null,macdSignal:null,macdHistogram:null,atr14:1,adx14:null},
 smc:{status:"READY",trend:"BULLISH",structure:[],fairValueGaps:[{direction:"BULLISH",top:99,bottom:98,midpoint:98.5,time:1700000000,mitigated:false}],liquiditySweeps:[],orderBlocks:[],swingHighs:[99.5,102,104],swingLows:[97]},
 fibonacci:{status:"INSUFFICIENT_DATA",direction:"UNKNOWN",retracementStatus:"UNAVAILABLE",retracementDepth:null,swingLow:null,swingHigh:null,currentPrice:null,levels:[],nearestLevel:null,distanceToNearest:null,message:"Unavailable"},
 confluence:{status:"READY",bias:"BULLISH",action:"BUY_BIAS",confirmedCategories:2,bullishCategories:2,bearishCategories:0,strength:"MODERATE",categories:[],warnings:[],explanation:"Two price-action confirmations."},...overrides};
}
test("planner returns no plan when confluence is WAIT",()=>{
 const result=buildTradePlan(makeInput({confluence:{status:"READY",bias:"NEUTRAL",action:"WAIT",confirmedCategories:1,bullishCategories:1,bearishCategories:0,strength:"WEAK",categories:[],warnings:[],explanation:"Mixed."}}));
 assert.equal(result.status,"NO_VALID_SETUP"); assert.equal(result.direction,"NONE"); assert.equal(result.stopLoss,null);
});
test("planner uses an ATR-based stop and ordered projected targets",()=>{
 const result=buildTradePlan(makeInput());
 assert.equal(result.status,"WAITING_FOR_ENTRY"); assert.equal(result.direction,"LONG");
 assert.ok(result.entryZone.low>=98); assert.ok(result.entryZone.high<=99);
 assert.ok(result.stopLoss<result.entryZone.low);
 assert.equal(result.targets.length,3);
 assert.ok(result.targets[0].price>result.entryZone.high);
 assert.ok(result.targets[1].price>result.targets[0].price);
 assert.ok(result.targets[2].price>result.targets[1].price);
 assert.equal(result.stopLoss,97);
 assert.match(result.stopReason,/1.5 × ATR/);
});
test("missing or incomplete multi-timeframe scan lowers context but does not veto a valid setup",()=>{
 const result=buildTradePlan(makeInput({multiTimeframe:null}));
 assert.equal(result.status,"WAITING_FOR_ENTRY"); assert.match(result.reason,/No fresh multi-timeframe scan supplied/);
});
test("opposing timeframes are contextual and do not automatically veto a valid setup",()=>{
 const result=buildTradePlan(makeInput({multiTimeframe:{generatedAt:Date.now(),status:"READY",bias:"BEARISH",decision:"WAIT",phase:"CONFLICT",higherTimeframeAgreement:1,setupTimeframeAgreement:1,triggerConfirmed:false,rows:[],warnings:[],explanation:"Conflict."}}));
 assert.equal(result.status,"WAITING_FOR_ENTRY"); assert.match(result.reason,/Timeframes conflict/);
});
