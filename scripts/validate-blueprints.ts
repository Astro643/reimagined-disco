// Validates every blueprint seed-dag.mjs would insert: the inline batches 1-5 plus the
// blueprints-extra batch files and the trigger backfill. Run:
//   node scripts/validate-blueprints.ts
import { readFileSync } from "node:fs";
import { validateBlueprint } from "../app/lib/dag.ts";
import batch6 from "./blueprints-extra/batch6.mjs";
import batch7 from "./blueprints-extra/batch7.mjs";
import batch8 from "./blueprints-extra/batch8.mjs";
import batch9 from "./blueprints-extra/batch9.mjs";
import batch10 from "./blueprints-extra/batch10.mjs";
import TRIGGER_BACKFILL from "./blueprints-extra/triggers.mjs";

const src = readFileSync(new URL("./seed-dag.mjs", import.meta.url), "utf8");
const start = src.indexOf("const BLUEPRINTS = [");
const end = src.indexOf("\n]\n// Extra batches");
if (start < 0 || end < 0) throw new Error("could not locate BLUEPRINTS array in seed-dag.mjs");
const literal = src.slice(src.indexOf("[", start), end + 2);
// The literal is pure data (object/array/string/number literals) — safe to evaluate.
const BLUEPRINTS = new Function(`return ${literal}`)() as {
  key: string;
  weight: number;
  definition: Record<string, unknown>;
}[];

BLUEPRINTS.push(...batch6, ...batch7, ...batch8, ...batch9, ...batch10);
for (const bp of BLUEPRINTS) {
  const def = bp.definition as { triggers?: string[] };
  if (!def.triggers?.length && TRIGGER_BACKFILL[bp.key]) def.triggers = TRIGGER_BACKFILL[bp.key];
}

const keys = new Map<string, number>();
let bad = 0;
let noTriggers = 0;
for (const bp of BLUEPRINTS) {
  keys.set(bp.key, (keys.get(bp.key) ?? 0) + 1);
  const result = validateBlueprint(bp.definition);
  if (!result.ok) {
    bad++;
    console.log(`INVALID ${bp.key}: ${result.error}`);
  }
  const triggers = (bp.definition as { triggers?: string[] }).triggers;
  if (!triggers?.length) {
    noTriggers++;
    console.log(`NO-TRIGGERS ${bp.key}`);
  }
}
for (const [key, count] of keys) {
  if (count > 1) {
    bad++;
    console.log(`DUPLICATE KEY ${key} x${count}`);
  }
}
console.log(`total=${BLUEPRINTS.length} invalid=${bad} missing_triggers=${noTriggers}`);
process.exit(bad ? 1 : 0);
