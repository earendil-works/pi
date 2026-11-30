/**
 * Cloudflare Workers entry, for Workers built with Wrangler.
 *
 * Wrangler's default `CompiledWasm` rule turns the `.wasm` import below into a `WebAssembly.Module`; Workers cannot
 * compile WebAssembly from bytes at runtime. Other bundlers do not support the import: use
 * `@earendil-works/pi-codemode/portable` with your own module there.
 *
 * Two ways to run code mode on Cloudflare:
 * - `RemoteCodemodeSandbox` with a {@link CodemodeSandboxDurableObject} deployed as its own Worker: scripts run in a
 *   separate isolate and never block the caller. Use this from a Durable Object that serves a session.
 * - {@link createInlineCodemodeSandbox}: scripts run on the caller's thread. Simplest; a script that computes blocks the
 *   caller until it awaits a tool or uses up its CPU budget.
 */
import { DurableObject } from "cloudflare:workers";
// One of the literal locations of the djs module (with wasm.ts): Wrangler needs the specifier as written.
import wasmImport from "@earendil-works/djs/wasm/djs.wasm";
import { DEFAULT_INLINE_CPU_BUDGET_MS } from "./limits.ts";
import { InlineCodemodeSandbox } from "./runtime/inline.ts";
import {
	type CodemodeRemoteExchange,
	type CodemodeRemoteRequest,
	type CodemodeServeOptions,
	type CodemodeStepReply,
	type CodemodeStepRequest,
	serveCodemodeRemote,
	serveCodemodeStep,
} from "./runtime/remote.ts";
import type { InlineCodemodeSandboxOptions } from "./types.ts";
import type { CodemodeWasmModule } from "./wasm.ts";

export * from "./portable.ts";

/**
 * The module, compiled by Wrangler. Its `CompiledWasm` rule makes the import a compiled module; the declaration
 * cannot say so (see cloudflare-modules.d.ts).
 */
export const cloudflareCodemodeWasm = wasmImport as unknown as CodemodeWasmModule;

/** @deprecated Use `cloudflareCodemodeWasm`: scripts run on djs, and this is its module. */
export const cloudflareQuickJSWasm: CodemodeWasmModule = cloudflareCodemodeWasm;

/** `InlineCodemodeSandbox` on the module Wrangler bundled, with its CPU budget of 2000 ms unless given. */
export function createInlineCodemodeSandbox(
	options: Omit<InlineCodemodeSandboxOptions, "wasm"> = {},
): InlineCodemodeSandbox {
	return new InlineCodemodeSandbox({ ...options, wasm: cloudflareCodemodeWasm });
}

/** VM memory limit of {@link CodemodeSandboxDurableObject} by default. Isolates have 128 MB in total. */
const REMOTE_MEMORY_LIMIT_BYTES = 32 * 1024 * 1024;

/**
 * The remote end of `RemoteCodemodeSandbox`: a Durable Object whose RPC methods run a script's VM, for a whole
 * `execute()` (calling back into the client for every tool call) or one step of a run the client drives.
 *
 * Deploy it as its own Worker and bind it from the Worker that runs your agent with `script_name`. A separate Worker
 * is what keeps scripts off the agent's thread: a class in the same Worker can share an isolate, and therefore a
 * thread, with the objects that call it.
 *
 * The object keeps no state between requests and never touches storage. Requests that reach the same instance share
 * its thread: a script that computes delays the others. Name instances per session (`getByName(sessionId)`) to keep one
 * session's scripts together, or per execution for full independence.
 *
 * Limits apply to every request, whatever the client asks for. Override the fields in a subclass:
 *
 *     export class CodemodeSandbox extends CodemodeSandboxDurableObject {
 *       protected maxCpuBudgetMs = 4000;
 *     }
 */
export class CodemodeSandboxDurableObject<Env = unknown> extends DurableObject<Env> {
	/** CPU budget per execution or step, in ms of computing; the client may only ask for less. */
	protected maxCpuBudgetMs: number = DEFAULT_INLINE_CPU_BUDGET_MS;
	/** @deprecated Use `maxCpuBudgetMs`. A subclass that sets it, in QuickJS's interrupt polls, replaces it. */
	protected maxInterruptBudget: number | undefined = undefined;
	/** VM memory per execution or step; the client may only ask for less. Default 32 MiB. */
	protected maxMemoryLimitBytes: number = REMOTE_MEMORY_LIMIT_BYTES;

	/** Called by `RemoteCodemodeSandbox` over RPC for an `execute()`. Resolves when the script has settled or was stopped. */
	execute(request: CodemodeRemoteRequest, exchange: CodemodeRemoteExchange): Promise<void> {
		return serveCodemodeRemote(request, exchange, this.limits());
	}

	/** Called by `RemoteCodemodeSandbox` over RPC for each step of a run it drives. Keeps nothing afterwards. */
	step(request: CodemodeStepRequest): Promise<CodemodeStepReply> {
		return serveCodemodeStep(request, this.limits());
	}

	private limits(): CodemodeServeOptions {
		return {
			wasm: cloudflareCodemodeWasm,
			...(this.maxInterruptBudget === undefined
				? { maxCpuBudgetMs: this.maxCpuBudgetMs }
				: { maxInterruptBudget: this.maxInterruptBudget }),
			maxMemoryLimitBytes: this.maxMemoryLimitBytes,
		};
	}
}
