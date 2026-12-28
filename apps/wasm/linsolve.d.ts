export interface LinSolveOptions {
  timeLimit?: number;
  gap?: number;
  nodeLimit?: number;
}

export interface LinSolveVariable {
  name: string;
  kind?: "continuous" | "integer" | "binary";
  lower?: number;
  upper?: number;
}

export interface LinSolveConstraint {
  name?: string;
  terms: Record<string, number>;
  lower?: number;
  upper?: number;
}

export interface LinSolveModel {
  name?: string;
  sense?: "minimize" | "maximize";
  variables: LinSolveVariable[];
  constraints?: LinSolveConstraint[];
  objective?: {
    terms?: Record<string, number>;
    constant?: number;
  };
}

export type LinSolveStatus =
  | "optimal"
  | "infeasible"
  | "unbounded"
  | "time_limit"
  | "node_limit"
  | "unproved";

export interface LinSolveResult {
  ok: true;
  status: LinSolveStatus;
  statusLabel: string;
  hasSolution: boolean;
  objective: number | null;
  bound: number | null;
  gap: number | null;
  nodes: number;
  iterations: number;
  seconds: number;
  values: Record<string, number>;
  rowValues: Record<string, number>;
  duals: Record<string, number>;
  reducedCosts: Record<string, number>;
}

export interface LoadOptions {
  wasmUrl?: string | URL;
  url?: string | URL;
  wasmBytes?: BufferSource | ArrayBuffer;
  bytes?: BufferSource | ArrayBuffer;
  module?: WebAssembly.Module;
  nowNs?: () => number | bigint;
}

export class LinSolveError extends Error {
  code: string;
  line: number | null;
  constructor(code: string, message: string, line?: number | null);
}

export interface LinSolve {
  abiVersion: number;
  solve(
    model: string | ArrayBuffer | ArrayBufferView | LinSolveModel,
    options?: LinSolveOptions,
  ): LinSolveResult;
  solveMps(mps: string | ArrayBuffer | ArrayBufferView, options?: LinSolveOptions): LinSolveResult;
  solveModel(model: LinSolveModel, options?: LinSolveOptions): LinSolveResult;
  dispose(): void;
}

export function loadLinSolve(options?: LoadOptions): Promise<LinSolve>;
