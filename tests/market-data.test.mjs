import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/market-data.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const sandbox = { exports: {}, module: { exports: {} } };
sandbox.module.exports = sandbox.exports;
runInContext(compiled, createContext(sandbox));
const { parseProviderDate } = sandbox.module.exports;

test("provider timestamps without timezone are interpreted as UTC", () => {
  assert.equal(
    parseProviderDate("2026-12-05 10:30:00"),
    Date.parse("2026-12-05T10:30:00Z"),
  );
});

test("provider timestamps with Z retain UTC", () => {
  assert.equal(
    parseProviderDate("2026-12-05T10:30:00Z"),
    Date.parse("2026-12-05T10:30:00Z"),
  );
});

test("provider timestamps with explicit offsets retain their offset", () => {
  assert.equal(
    parseProviderDate("2026-12-05T10:30:00+03:00"),
    Date.parse("2026-12-05T07:30:00Z"),
  );
});

test("invalid or empty provider timestamps are rejected", () => {
  assert.equal(parseProviderDate(""), null);
  assert.equal(parseProviderDate("not-a-date"), null);
});
