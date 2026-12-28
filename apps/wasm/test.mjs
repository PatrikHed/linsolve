import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { loadLinSolve, LinSolveError } from "./linsolve.js";

const wasmPath = process.argv[2] ?? fileURLToPath(new URL("./linsolve.wasm", import.meta.url));
const wasmBytes = fs.readFileSync(wasmPath);
const solver = await loadLinSolve({ wasmBytes });

const mps = `NAME furniture
OBJSENSE
    MAX
ROWS
 N OBJ
 L wood
 L hours
COLUMNS
    desks OBJ 7
    desks wood 4
    desks hours 2
    chairs OBJ 5
    chairs wood 3
    chairs hours 1
RHS
    RHS1 wood 240
    RHS1 hours 100
ENDATA
`;

const mpsResult = solver.solveMps(mps, { timeLimit: 5 });
assert.equal(mpsResult.status, "optimal");
assert.ok(Math.abs(mpsResult.objective - 410) < 1e-6);
assert.ok(Math.abs(mpsResult.values.desks - 30) < 1e-6);
assert.ok(Math.abs(mpsResult.values.chairs - 40) < 1e-6);
assert.ok(Math.abs(mpsResult.duals.wood - 1.5) < 1e-6);
assert.ok(Math.abs(mpsResult.duals.hours - 0.5) < 1e-6);

const model = {
  name: "bakery",
  sense: "maximize",
  variables: [
    { name: "bread", upper: 40 },
    { name: "cake", kind: "integer" },
  ],
  constraints: [
    { name: "oven", terms: { bread: 1, cake: 3 }, upper: 60 },
  ],
  objective: { terms: { bread: 2, cake: 7 } },
};
const modelResult = solver.solve(model);
assert.equal(modelResult.status, "optimal");
assert.ok(Math.abs(modelResult.objective - 140) < 1e-6);
assert.ok(Math.abs(modelResult.values.cake - 20) < 1e-6);
assert.ok(Math.abs(modelResult.values.bread) < 1e-6);

const infeasible = solver.solveModel({
  variables: [{ name: "x", upper: 1 }],
  constraints: [{ name: "too_much", terms: { x: 1 }, lower: 2 }],
  objective: { terms: { x: 1 } },
});
assert.equal(infeasible.status, "infeasible");
assert.equal(infeasible.hasSolution, false);
assert.equal(infeasible.objective, null);
assert.equal(infeasible.gap, null);
assert.deepEqual(infeasible.values, {});

for (const [input, code] of [
  ["garbage", "invalid_mps"],
  [{ variables: [{ name: "x" }], constraints: [{ terms: { y: 1 }, upper: 1 }] }, "invalid_model"],
  [{ variables: [{ name: "x" }, { name: "x" }] }, "invalid_model"],
]) {
  assert.throws(() => solver.solve(input), (error) => error instanceof LinSolveError && error.code === code);
}
assert.throws(() => solver.solveMps(mps, { timeLimit: -1 }), (error) => error instanceof LinSolveError && error.code === "invalid_options");

let ticks = 0;
const stepped = await loadLinSolve({ wasmBytes, nowNs: () => (ticks += 2_000_000_000) });
const limited = stepped.solveMps(mps, { timeLimit: 1 });
assert.equal(limited.status, "time_limit");
assert.ok(limited.seconds > 0);

// A long answer takes one solve too: no tick of the clock falls outside the time it reports.
const many = Array.from({ length: 300 }, (_, i) => ({ name: `a_variable_with_a_long_name_${i}`, kind: "integer", upper: 3 }));
const terms = Object.fromEntries(many.map((v, i) => [v.name, 1 + (i % 7)]));
const before = ticks;
const long = stepped.solveModel({ sense: "maximize", variables: many, constraints: [{ terms, upper: 100.5 }], objective: { terms } });
assert.equal(long.status, "optimal");
assert.ok(JSON.stringify(long).length > 8192);
assert.equal((ticks - before) / 1e9, long.seconds + 2);

stepped.dispose();
assert.throws(() => stepped.solveMps(mps), /disposed/);
solver.dispose();
console.log("ok");
