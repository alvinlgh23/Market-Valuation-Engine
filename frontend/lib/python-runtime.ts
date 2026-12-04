import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const execute = promisify(execFile);
export type RuntimeCode = "EXECUTABLE_NOT_FOUND" | "UNSUPPORTED_PYTHON_VERSION" | "MISSING_DEPENDENCY" | "PROCESS_TIMEOUT" | "NONZERO_EXIT" | "INVALID_JSON" | "OUTPUT_LIMIT" | "INVALID_INPUT" | "UNSUPPORTED_ACTION";
export class PythonRuntimeError extends Error {
  code: RuntimeCode;
  constructor(code: RuntimeCode, message: string) { super(message); this.code = code; }
}
export function runtimeError(error: unknown) {
  if (error instanceof PythonRuntimeError) return { code: error.code, message: error.message };
  return { code: "NONZERO_EXIT", message: error instanceof Error ? error.message : String(error) };
}
type Executor = (file: string, args: string[], options: { cwd: string; timeout: number; maxBuffer: number }) => Promise<{ stdout: string; stderr: string }>;
export function createPythonRuntime(run: Executor = execute as Executor) {
  const checked = new Map<string, Promise<void>>();
  async function call(executable: string, args: string[], timeout: number) {
    try {
      return await run(executable, args, { cwd: path.resolve(process.cwd(), ".."), timeout, maxBuffer: 20 * 1024 * 1024 });
    } catch (error) {
      const e = error as { code?: string; killed?: boolean; stderr?: string; message?: string };
      const code: RuntimeCode = e.code === "ENOENT" ? "EXECUTABLE_NOT_FOUND"
        : e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "OUTPUT_LIMIT"
        : e.killed ? "PROCESS_TIMEOUT"
        : /ModuleNotFoundError|ImportError/.test(e.stderr || "") ? "MISSING_DEPENDENCY" : "NONZERO_EXIT";
      throw new PythonRuntimeError(code, `${code}: ${e.stderr?.trim().split("\n").at(-1) || e.message || "Python execution failed"}`);
    }
  }
  return async function runPythonJson<T>(args: string[], timeout = 180_000): Promise<T> {
    const script = args[1], action = args[2];
    const allowed = script === "model.py" ? ["valuation"] : script === "company_research.py" ? ["resolve", "analyze", "open", "index"] : script === "research_system.py" ? ["full"] : [];
    // Checklist 8.1: the judgment card runs only as `--summary` or as one validated ticker with `--json`.
    const verdictCall = script === "company_verdict.py" && (((action === "--summary" || action === "--drivers" || action === "--fx" || action === "--events") && args.length === 3) || (/^[A-Z0-9.^=-]{1,12}$/.test(action ?? "") && args.length === 4 && args[3] === "--json"));
    // Checklists 15-17: the market story runs only as `market_story.py --json`.
    const storyCall = script === "market_story.py" && action === "--json" && args.length === 3;
    // P20 item 6: the daily background refresh can only be started or asked for its status.
    // `--start --scheduled` is the cron after the US close (it repeats a refresh an earlier start made the same day).
    const refreshCall = script === "daily_refresh.py" && (((action === "--status" || action === "--start") && args.length === 3)
      || (action === "--start" && args[3] === "--scheduled" && args.length === 4));
    if (args[0] !== "-B" || !(allowed.includes(action) || verdictCall || storyCall || refreshCall)) throw new PythonRuntimeError("UNSUPPORTED_ACTION", "Unsupported research action.");
    const executable = process.env.CHAINSTOX_PYTHON_EXECUTABLE?.trim() || "python3";
    if (!checked.has(executable)) checked.set(executable, call(executable, ["--version"], 10_000).then(({ stdout, stderr }) => {
      const version = /^Python (\d+)\.(\d+)/.exec(`${stdout}${stderr}`.trim());
      if (!version || Number(version[1]) !== 3 || Number(version[2]) < 10) throw new PythonRuntimeError("UNSUPPORTED_PYTHON_VERSION", "Python 3.10 or newer is required.");
    }).catch(error => { checked.delete(executable); throw error; }));
    await checked.get(executable);
    // The engines live in engine/; the working directory stays the repository root.
    const { stdout } = await call(executable, ["-B", `engine/${script}`, ...args.slice(2)], timeout);
    try { return JSON.parse(stdout) as T; }
    catch { throw new PythonRuntimeError("INVALID_JSON", "Python returned invalid JSON."); }
  };
}
export const runPythonJson = createPythonRuntime();
