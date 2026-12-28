const ABI_VERSION = 1;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class LinSolveError extends Error {
  constructor(code, message, line = null) {
    super(line == null ? message : `${message} (line ${line})`);
    this.name = "LinSolveError";
    this.code = code;
    this.line = line;
  }
}

function defaultNowNs() {
  return performance.now() * 1e6;
}

function clockValue(nowNs) {
  const value = nowNs();
  return typeof value === "bigint" ? value : BigInt(Math.trunc(value));
}

async function compileModule(options) {
  if (options.module instanceof WebAssembly.Module) return options.module;
  let bytes = options.wasmBytes ?? options.bytes;
  if (bytes == null) {
    const source = options.wasmUrl ?? options.url ?? new URL("./linsolve.wasm", import.meta.url);
    const response = await fetch(source);
    if (!response.ok) {
      throw new Error(`LinSolve: could not load wasm from ${source}: ${response.status} ${response.statusText}`);
    }
    bytes = await response.arrayBuffer();
  }
  return WebAssembly.compile(bytes);
}

function inputBytes(value) {
  if (typeof value === "string") return encoder.encode(value);
  if (value instanceof Uint8Array) return value;
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  throw new TypeError("LinSolve: model must be MPS text or bytes");
}

export async function loadLinSolve(options = {}) {
  const module = await compileModule(options);
  const nowNs = options.nowNs ?? defaultNowNs;
  const instance = await WebAssembly.instantiate(module, {
    env: {
      linsolve_host_now_ns: () => clockValue(nowNs),
    },
  });
  const wasm = instance.exports;
  wasm.__wasm_call_ctors?.();
  const version = wasm.linsolve_abi_version();
  if (version !== ABI_VERSION) {
    throw new Error(`LinSolve: wasm ABI ${version} does not match wrapper ABI ${ABI_VERSION}`);
  }

  let outputPtr = 0;
  let outputCapacity = 0;
  let disposed = false;

  function allocate(bytes) {
    const size = Math.max(bytes.length, 1);
    const ptr = wasm.blood_alloc(size, 16) >>> 0;
    if (ptr === 0) throw new Error("LinSolve: out of memory");
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
    return { ptr, size };
  }

  function ensureOutput(needed) {
    if (outputCapacity >= needed) return;
    if (outputPtr !== 0) wasm.blood_free(outputPtr, outputCapacity);
    const capacity = Math.max(needed, 4096);
    const ptr = wasm.blood_alloc(capacity, 16) >>> 0;
    if (ptr === 0) {
      outputPtr = 0;
      outputCapacity = 0;
      throw new Error("LinSolve: out of memory");
    }
    outputPtr = ptr;
    outputCapacity = capacity;
  }

  function encodeOptions(solveOptions) {
    const encodedOptions = JSON.stringify(solveOptions ?? {});
    if (typeof encodedOptions !== "string") throw new TypeError("LinSolve: options must be a plain object");
    return encoder.encode(encodedOptions);
  }

  function runSolve(exportName, modelBytes, solveOptions) {
    if (disposed) throw new Error("LinSolve: solver was disposed");
    if (typeof wasm[exportName] !== "function") {
      throw new Error(`LinSolve: wasm module does not export ${exportName}`);
    }
    const optionBytes = encodeOptions(solveOptions);
    const modelInput = allocate(modelBytes);
    const optionInput = allocate(optionBytes);
    try {
      ensureOutput(4096);
      while (true) {
        const written = Number(
          wasm[exportName](
            modelInput.ptr,
            modelBytes.length,
            optionInput.ptr,
            optionBytes.length,
            outputPtr,
            outputCapacity,
          ),
        );
        if (written < 0) {
          ensureOutput(-written - 1);
          continue;
        }
        const text = decoder.decode(new Uint8Array(wasm.memory.buffer, outputPtr, written));
        const result = JSON.parse(text);
        if (!result.ok) {
          const error = result.error ?? {};
          throw new LinSolveError(error.code ?? "error", error.message ?? "LinSolve failed", error.line ?? null);
        }
        return result;
      }
    } finally {
      wasm.blood_free(modelInput.ptr, modelInput.size);
      wasm.blood_free(optionInput.ptr, optionInput.size);
    }
  }

  function solveMps(mps, solveOptions = {}) {
    return runSolve("linsolve_solve_mps", inputBytes(mps), solveOptions);
  }

  function solveModel(model, solveOptions = {}) {
    const encoded = JSON.stringify(model);
    if (typeof encoded !== "string") throw new TypeError("LinSolve: model must be a plain object");
    return runSolve("linsolve_solve_model", encoder.encode(encoded), solveOptions);
  }

  function solve(model, solveOptions = {}) {
    if (typeof model === "string" || ArrayBuffer.isView(model) || model instanceof ArrayBuffer) {
      return solveMps(model, solveOptions);
    }
    if (model instanceof Object) return solveModel(model, solveOptions);
    throw new TypeError("LinSolve: model must be MPS text, bytes, or a model object");
  }

  function dispose() {
    if (disposed) return;
    if (outputPtr !== 0) wasm.blood_free(outputPtr, outputCapacity);
    outputPtr = 0;
    outputCapacity = 0;
    disposed = true;
  }

  return { abiVersion: ABI_VERSION, solve, solveMps, solveModel, dispose };
}
