<img src="assets/icon.svg" width="64" height="64" alt="">

# LinSolve

Linear and mixed-integer optimisation in [Blood](https://github.com/anomalyco/blood). You describe the model and solve it with the same library. It uses no other packages, no C code and no external solver.

```blood
let m = linsolve.Model.new("bakery")
let bread = m.var("bread", upper: 40.0)
let cake = m.integer("cake")
m.constrain("oven", bread.plus(cake.times(3.0)).le(60.0))
m.maximize(bread.times(2.0).plus(cake.times(7.0)))

let s = m.solve()
s.objective      // 140
s.whole(cake)    // 20
```

## Getting started

You need Blood 0.0.25. The workspace pins that version, and Blood downloads it if you have another one.

```sh
blood run examples.diet.main                   # a linear model with shadow prices
blood run examples.production.main             # solve, change the model, solve again
blood run --release examples.facility.main     # an integer model on every core
blood test --engine native
```

The examples are in [apps/examples](apps/examples). To use the library in another package of this workspace, add `Dep { name: "linsolve", caps: [.Scheduler] }` to its `deps`. From another repository, name the source too:

```blood
Dep { name: "linsolve", caps: [.Scheduler], source: .Git { url: "https://github.com/PatrikHed/linsolve.git", branch: "main", path: "pkg/linsolve" } }
```

`solve_parallel` needs `.Scheduler` to run on several cores. Blood asks for it even if you only call `solve`.

Build with `--release` when speed matters.

## Coming from sasoptpy

| sasoptpy | LinSolve |
| --- | --- |
| `m = so.Model(name='diet')` | `let m = linsolve.Model.new("diet")` |
| `m.add_variable(name='x', lb=0, ub=5)` | `m.var("x", upper: 5.0)` |
| `m.add_variable(vartype=so.BIN, name='y')` | `m.binary("y")` |
| `m.add_variables(foods, name='buy')` | `m.vars_by("buy", foods)`, then `buy.at("oats")` |
| `m.add_variables(range(n), range(k), name='x')` | `m.vars2("x", n, k)`, then `x[i][j]` |
| `2 * x + 3 * y` | `x.times(2.0).plus(y.times(3.0))` |
| `so.expr_sum(c[i] * x[i] for i in I)` | `linsolve.sum([x[i].times(c[i]) for i in I])` or `linsolve.dot(c, x)` |
| `m.add_constraint(e <= 10, name='cap')` | `m.constrain("cap", e.le(10.0))` |
| `x <= 100 * y` | `x.le_expr(y.times(100.0))` |
| `m.add_constraints((... for i in I), name='c')` | `m.constrain_all("c", [... for i in I])` |
| `m.set_objective(e, sense=so.MIN, name='cost')` | `m.minimize(e)` |
| `m.export_mps()` and a call to HiGHS | `m.solve()` |
| `x.get_value()` | `s.value(x)` |
| `c.get_dual()` | `s.dual(c)` |

Blood has no operator overloading, which is why expressions are written with methods.

## Solving

```blood
let s = m.solve(time_limit: 60.0, gap: 0.01)
```

`s.status` is `Optimal`, `Infeasible`, `Unbounded`, `TimeLimit`, `NodeLimit` or `Unproved`. After a limit, `s.has_solution()` says whether something was found and `s.gap()` how far it can be from the best. The default gap is 0.01%, like HiGHS.

Reading a solution: `value`, `whole`, `is_on`, `eval` (any expression), `row_value`, and `table(m)` for a printout of everything that is not zero. Models without integer variables also have `dual` and `reduced_cost`.

Changing a model and solving again: `set_bounds`, `fix`, `set_row_bounds`, `drop_row`, or a new objective. `m.start_from(s)` starts the next integer solve from an earlier solution.

On several cores:

```blood
let s = provide { std.tasks.PoolTasks } { m.solve_parallel(time_limit: 60.0) }
```

This takes the same course every time on the same number of threads, unless the time limit ends it. It only helps integer models.

WebAssembly has no clock of its own. `m.solve_with_clock(o)` uses a clock from a `linsolve.Clock` layer, which is how the browser wrapper supplies time limits and `s.seconds`. `m.solve` and `m.solve_parallel` keep using the system clock.

`linsolve.read_mps(bytes)` reads MPS files, `m.to_mps()` writes them, and `m.to_lp()` gives a readable listing.

## Command line

```sh
blood build linsolve_cli.main -o linsolve
./linsolve model.mps --time 60 --gap 0.01
```

`./linsolve --help` lists the options.

## In the browser

Build the WebAssembly module and use the JavaScript wrapper in [apps/wasm](apps/wasm):

```sh
blood build linsolve_wasm.solve_mps --target wasm32-unknown-unknown --emit cdylib --release -o apps/wasm/linsolve.wasm
```

`linsolve.js` is an ES module with no dependencies. Copy it, `linsolve.d.ts` and the built `linsolve.wasm` into your site, or import them from here:

```js
import { loadLinSolve } from "./apps/wasm/linsolve.js";

const solver = await loadLinSolve();
const result = solver.solve({
    sense: "maximize",
    variables: [
        { name: "bread", upper: 40 },
        { name: "cake", kind: "integer" },
    ],
    constraints: [
        { name: "oven", terms: { bread: 1, cake: 3 }, upper: 60 },
    ],
    objective: { terms: { bread: 2, cake: 7 } },
}, { timeLimit: 5 });

result.status        // "optimal"
result.objective     // 140
result.values        // { bread: 0, cake: 20 }
result.duals         // { oven: ... } for linear models, {} for integer models
```

A variable is `continuous` (the default), `integer` or `binary`, with optional `lower` and `upper`. A constraint has `terms` and one or both of `lower` and `upper`. `solveMps(mps, options)` takes free or fixed MPS text or bytes. `solve` takes either an MPS input or a model object, and `solveModel` always takes a model object.

Options are `timeLimit` in seconds, `gap` as a fraction and `nodeLimit`. A result also has `statusLabel`, `hasSolution`, `bound`, `gap`, `nodes`, `iterations`, `seconds`, `rowValues` and `reducedCosts`. `objective`, `bound` and `gap` are `null` when there is no solution. Bad input throws `LinSolveError` with `code`, `message` and, for MPS, `line`.

Calls are synchronous; run long solves in a Web Worker to keep the page responsive. WebAssembly here is single-threaded, so `solve_parallel` gives no speedup there. [apps/wasm/demo.html](apps/wasm/demo.html) is a browser example, and `node apps/wasm/test.mjs` checks the wrapper against the built `apps/wasm/linsolve.wasm`. Add `--opt z` to the build command for a smaller module.

For other languages, the module exports `linsolve_solve_mps(model_ptr, model_len, options_ptr, options_len, out_ptr, out_len) -> i64`, `linsolve_solve_model` with the same arguments, and `linsolve_abi_version() -> u32`. The answer is JSON written to `out`: a non-negative return is its byte length, and a negative `r` asks for `-r - 1` bytes. Allocate with `blood_alloc(size, 16)`, free with `blood_free(ptr, size)`, and call `__wasm_call_ctors()` once. The module imports `env.linsolve_host_now_ns() -> i64` for its monotonic clock in nanoseconds.

## What it does inside

- **Linear models:** presolve, a bounded dual simplex with steepest-edge pricing and bound flipping, a primal simplex to clean up, and a sparse LU factorisation with Forrest–Tomlin updates. Duals and reduced costs are always those of the model as you wrote it.
- **Integer models:** presolve, probing, rounding, zero-half, cover and network cuts, branch and bound with reliability branching, cuts learnt from closed nodes, symmetry breaking, dives, neighbourhood searches and restarts.

## How fast it is

Measured on an Apple M4 against HiGHS 1.16.1, with a limit of 10 seconds per model and a gap of 0.01%. Times are geometric means, and a model that hit the limit counts as 10 seconds.

| Models | | Solved | Time |
| --- | --- | --- | --- |
| 24 typical models: facility location, lot sizing, rosters, scheduling, routing, squad selection | HiGHS, 1 thread | 20 | 0.66 s |
| | LinSolve, 1 thread | 21 | 0.31 s |
| | HiGHS, 10 threads | 21 | 0.60 s |
| | LinSolve, 10 threads | 22 | 0.26 s |
| 55 models from MIPLIB and the HiGHS test set | HiGHS, 1 thread | 32 | 1.35 s |
| | LinSolve, 1 thread | 35 | 0.96 s |
| 21 linear models from Netlib and Mészáros's collection of difficult ones | HiGHS, 1 thread | 21 | 0.19 s |
| | LinSolve, 1 thread | 21 | 0.14 s |

LinSolve was tuned on these same models. As a check, both solvers also ran 102 generated models that LinSolve was not tuned on, 48 of them of kinds it had not seen. Both solved all of them, and LinSolve took a little under half the time on average.

HiGHS is still faster on some models. With 60 seconds for each of the 24 hardest above, LinSolve solves 15 and HiGHS 12, all of which are among the 15. But `timtab1` takes LinSolve 59 of those seconds and HiGHS 23, and HiGHS is also up to twice as fast on `enlight_hard`, `rout`, `noswot`, `squad500x5` and `mod011`.

The answers were compared with those of HiGHS on more than 50,000 small random integer models, without a wrong one.

Integer variables are exactly whole in every solution. Very large and very small numbers in one model are still best avoided, as in any solver that calculates with 16 digits. To see how far it goes, LinSolve was tested on small random models full of them, against exact results:

| Models | Wrong | `Unproved` |
| --- | --- | --- |
| 100,000 integer models with coefficients of a million to 200 billion on yes/no variables | 1 | 5 |
| 60,000 linear models with coefficients down to 0.0000001 next to ordinary ones | 13 | 9 |

`Unproved` means that LinSolve checked its own result and could not confirm it.

## Limits

- Linear constraints and objectives only, with continuous, integer and binary variables. There are no quadratic terms, semi-continuous variables or special ordered sets.
- There is no interior-point method, so very large linear models will be slow.
- Blood is pre-alpha. A new compiler version may need changes here.

## Licence

Copyright 2026 PatrikHed. LinSolve is available under the [Apache License 2.0](LICENSE).

This licence also covers every earlier commit in this repository, including those from before the `LICENSE` file was added.
