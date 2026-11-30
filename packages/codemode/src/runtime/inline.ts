/**
 * Runs each script's djs VM on the calling thread. Works in any runtime with WebAssembly: a step of the script yields
 * to the event loop every few milliseconds while it computes, so the host's timers, I/O, the deadline, and an abort
 * keep working while `while (true) {}` runs. One built-in call (a sort or a split of a large value) runs to its end, or
 * to the end of the run's CPU budget, without yielding, though: where a blocked thread matters and
 * `node:worker_threads` exists, use `CodemodeSandbox`, which runs each VM in a worker of its own.
 *
 * Where the clock does not move while code runs (Cloudflare Workers and Durable Objects), a step cannot yield on time
 * and a script that computes blocks the caller until it calls a tool: give it an `interruptBudget` there, and use
 * `RemoteCodemodeSandbox` to keep scripts off a thread that must stay responsive.
 */

import { DEFAULT_INTERRUPT_BUDGET, fuelOfBudget } from "../limits.ts";
import { engineBuild } from "../replay.ts";
import { type CodemodeScope, openRun, type RunStart, type VmRun } from "../run.ts";
import type { InlineCodemodeSandboxOptions } from "../types.ts";
import { engineModule } from "../wasm.ts";
import { CodemodeSandboxBase } from "./execution.ts";

/**
 * Runs JavaScript and TypeScript in a djs VM (a separate wasm instance) on the calling thread: `execute()` runs a
 * script with the sandbox's tools and globals; `begin()` and `resume()` give the host a run to drive itself, which it
 * can save while the script waits and continue later, in another process.
 */
export class InlineCodemodeSandbox extends CodemodeSandboxBase {
	/** A CPU budget of about 2 s: a script on this thread blocks the caller while it computes. */
	protected readonly defaultFuel = fuelOfBudget(DEFAULT_INTERRUPT_BUDGET);
	private readonly options: InlineCodemodeSandboxOptions;

	constructor(options: InlineCodemodeSandboxOptions = {}) {
		super(options);
		this.options = options;
	}

	/** A run on this thread, with the module loaded on first use and the CPU budget of `defaultFuel` unless given. */
	protected async open(scope: CodemodeScope, start: RunStart): Promise<VmRun> {
		const module = await engineModule(this.options.wasm);
		return openRun({ module, ...this.limits, fuel: this.limits.fuel ?? this.defaultFuel }, scope, start);
	}

	protected async engineName(): Promise<string> {
		return engineBuild(await engineModule(this.options.wasm));
	}
}
